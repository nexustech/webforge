import { CopilotClient, RuntimeConnection } from "@microsoft/copilot-sdk";
import { createPerMinute } from "../../../shared/per-minute.js";
import { log } from "../../log.js";
import {
  makeRunFolder,
  type RunFolder,
  removeRunFolder,
  runtimeEnvironment,
} from "./run-folder.js";

/**
 * The life of Copilot's runtime (6.37c, ADR 0030): a program of GitHub's, run as a child process
 * with an environment and a folder of its own. It starts at the first need, never with Webforge,
 * and each reply, draft and model list holds it from start to end, a question's wait included. It
 * stops five minutes after the last lets go, or at once when its sign-in goes or Webforge quits.
 *
 * The SDK puts the runtime's last output in its errors' messages: only our own codes are logged.
 */

/** How long it's kept with nothing holding it. */
const IDLE_STOP_MS = 5 * 60_000;

/** How long a start may take: an antivirus may read the whole program first. */
const START_MS = 30_000;

/** How long one kept running has to say it still does. */
const ANSWER_MS = 5_000;

/**
 * How long it has to stop by itself before it's ended: less than quitting waits for a feature
 * (`app-lifecycle.ts`), so one that hangs is ended before Webforge is gone.
 */
const STOP_MS = 1_500;

/** What a holder has of the runtime, until it lets go. */
export type RuntimeHold = {
  readonly status: "held";
  /** Throws once the run has been stopped: the SDK would start the program again by itself. */
  readonly client: CopilotClient;
  readonly folder: RunFolder;
  /** Lets go of it: once, however often it's called. */
  release(): void;
};

/** See the top of this file. */
export type CopilotRuntime = {
  /**
   * Holds the runtime, started if need be. `start-failed` for a minute after a failed start;
   * `stopped` if it was stopped meanwhile, as by a sign-out.
   */
  hold(): Promise<RuntimeHold | { readonly status: "start-failed" | "stopped" }>;
  /**
   * Whether Copilot is the provider now. Once it isn't, whatever holds the runtime finishes, and it
   * stops with no five minutes; chosen again before then, it's kept.
   */
  chosen(isChosen: boolean): void;
  /** Stops it at once, whatever holds it. Never rejects. */
  stop(): Promise<void>;
};

export type CopilotRuntimeOptions = {
  readonly userData: string;
  /** Where the runtime's program is. */
  readonly path: () => string;
  /** The folders a crash left are gone: no run starts before. */
  readonly swept: Promise<void>;
};

/** One run of the program, from the moment it's asked for. */
type Run = {
  /** Whether it started. */
  readonly started: Promise<boolean>;
  /** Its program and folder, once made. */
  program?: Program;
  holds: number;
  idle?: ReturnType<typeof setTimeout>;
  /** Stopped for good, as at a sign-out, whether or not it had started. */
  stopped: boolean;
};

type Program = { readonly client: CopilotClient; readonly folder: RunFolder };

/** `work`, or a rejection once `ms` have passed. */
export async function within<T>(ms: number, work: Promise<T>): Promise<T> {
  const { promise: late, reject } = Promise.withResolvers<never>();
  const timer = setTimeout(() => reject(new Error("Out of time")), ms);
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Ends a program, asked first, then forced, and removes its folder. Never rejects. */
async function end({ client, folder }: Program): Promise<void> {
  try {
    await within(STOP_MS, client.stop());
  } catch {
    await client
      .forceStop()
      .catch(() => log.error("Webforge could not stop Copilot", { code: "copilot-stop" }));
  }
  await removeRunFolder(folder.path);
}

/** The runtime's keeper: at most one run at a time is given out. */
export function createCopilotRuntime(options: CopilotRuntimeOptions): CopilotRuntime {
  const startFailed = createPerMinute(1, () => performance.now());
  /** Whether another provider is chosen now. */
  let left = false;
  /** The run given out now. */
  let current: Run | undefined;
  /** The runs being ended, for a stop to wait for: one that hung is given up while it still runs. */
  const endings = new Set<Promise<void>>();

  /** Starts `run`'s program: whether it did. */
  const start = async (run: Run): Promise<boolean> => {
    try {
      await options.swept;
      const folder = await makeRunFolder(options.userData);
      if (run.stopped) {
        await removeRunFolder(folder.path);
        return false;
      }
      const client = new CopilotClient({
        mode: "empty",
        // The SDK's own default runs it inside this process.
        runtime: RuntimeConnection.forSpawnedStdio({
          path: options.path(),
          env: runtimeEnvironment(folder, process.env),
          baseDirectory: folder.home,
          workingDirectory: folder.work,
        }),
        github: { useLoggedInUser: false },
        observability: { logLevel: "none" },
        sessionFs: {
          initialCwd: folder.work,
          sessionStatePath: "/state",
          conventions: process.platform === "win32" ? "windows" : "posix",
        },
      });
      run.program = { client, folder };
      await within(START_MS, client.start());
      return !run.stopped;
    } catch {
      // Stopped as it started: whoever stopped it ends it.
      if (run.stopped) return false;
      log.error("Webforge could not start Copilot", { code: "copilot-start" });
      startFailed.count();
      if (run.program !== undefined) await end(run.program);
      return false;
    }
  };

  const begin = (): Run => {
    const { promise: started, resolve } = Promise.withResolvers<boolean>();
    const run: Run = { started, holds: 0, stopped: false };
    void start(run).then(resolve);
    return run;
  };

  /** Ends `run`, if it's still the one given out. */
  const letGo = async (run: Run): Promise<void> => {
    if (current !== run) return;
    current = undefined;
    clearTimeout(run.idle);
    if (run.program === undefined) return;
    const ending = end(run.program);
    endings.add(ending);
    await ending;
    endings.delete(ending);
  };

  /** Counts a holder of `run`, from before it has started: gives how it lets go. */
  const holding = (run: Run): (() => void) => {
    clearTimeout(run.idle);
    run.holds += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      run.holds -= 1;
      if (run.holds > 0 || current !== run) return;
      if (left) void letGo(run);
      else run.idle = setTimeout(() => void letGo(run), IDLE_STOP_MS);
    };
  };

  const heldRun = (run: Run, { client, folder }: Program, release: () => void): RuntimeHold => ({
    status: "held",
    get client() {
      if (current !== run) throw new Error("Copilot has stopped");
      return client;
    },
    folder,
    release,
  });

  return {
    hold: async () => {
      left = false;
      for (;;) {
        const kept = current;
        if (kept === undefined && startFailed.full()) return { status: "start-failed" };
        const run = kept ?? begin();
        current = run;
        const release = holding(run);
        const started = await run.started;
        if (run.stopped) return { status: "stopped" };
        if (!started || run.program === undefined) {
          if (current === run) current = undefined;
          return { status: "start-failed" };
        }
        const held = heldRun(run, run.program, release);
        if (kept === undefined) return held;
        const answers = await within(ANSWER_MS, run.program.client.ping()).then(
          () => true,
          () => false,
        );
        if (run.stopped) return { status: "stopped" };
        if (answers) return held;
        // It has crashed, or hangs, and nothing said so: another takes its place.
        void letGo(run);
      }
    },
    chosen: (isChosen) => {
      left = !isChosen;
      if (left && current?.holds === 0) void letGo(current);
    },
    stop: async () => {
      if (current !== undefined) {
        current.stopped = true;
        void letGo(current);
      }
      await Promise.all(endings);
    },
  };
}
