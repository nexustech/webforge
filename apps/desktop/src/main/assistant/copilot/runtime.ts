import { CopilotClient, RuntimeConnection } from "@microsoft/copilot-sdk";
import { createPerMinute } from "../../../shared/per-minute.js";
import { inTime } from "../../in-time.js";
import { log } from "../../log.js";
import { createUnderWay } from "../../under-way.js";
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
 * The SDK puts the runtime's last output in its errors' messages: Webforge's log is given our own
 * codes only. The SDK also copies each line the program writes to its error output to ours, which
 * the log file doesn't hold, but a terminal, or a Linux session's journal, does.
 */

/** How long it's kept with nothing holding it. */
const IDLE_STOP_MS = 5 * 60_000;

/** How long a start may take: an antivirus may read the whole program first. */
const START_MS = 30_000;

/** How long one kept running has to say it still does. */
const ANSWER_MS = 5_000;

/**
 * How long it has to stop by itself before it's ended: well within what quitting waits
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
  /** Stops it at once, whatever holds it, and waits for its folder to go. Never rejects. */
  stop(): Promise<void>;
};

export type CopilotRuntimeOptions = {
  readonly userData: string;
  /** Where the runtime's program is. */
  readonly path: () => string;
  /** Asked as each run starts, and waited for: the folders left of earlier ones are being removed. */
  readonly swept: () => Promise<void>;
};

/** One run of the program, from the moment it's asked for. */
type Run = {
  /** Its program once it has started: undefined if it didn't. */
  readonly started: Promise<Program | undefined>;
  /** Its program from before it's started, for a stop to end. */
  program?: Program;
  holds: number;
  idle?: ReturnType<typeof setTimeout>;
};

type Program = { readonly client: CopilotClient; readonly folder: RunFolder };

/** Ends a program, asked first, then forced, and removes its folder. Never rejects. */
async function end({ client, folder }: Program): Promise<void> {
  try {
    await inTime(STOP_MS, client.stop());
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
  /** How many times it was stopped: whoever asked for it before one is given none after it. */
  let stops = 0;
  /** The run given out now. */
  let current: Run | undefined;
  /** The runs being ended, for a stop to wait for: one that hung is given up while it still runs. */
  const endings = createUnderWay();

  /** Starts `run`'s program: undefined if it couldn't, or was stopped first. */
  const start = async (run: Run): Promise<Program | undefined> => {
    const before = stops;
    let folder: RunFolder | undefined;
    try {
      await options.swept();
      folder = await makeRunFolder(options.userData);
      if (stops !== before) {
        await removeRunFolder(folder.path);
        return undefined;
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
      const program = { client, folder };
      run.program = program;
      await inTime(START_MS, client.start());
      return program;
    } catch {
      // Stopped as it started: whoever stopped it ends it.
      if (stops !== before) return undefined;
      log.error("Webforge could not start Copilot", { code: "copilot-start" });
      startFailed.count();
      if (run.program !== undefined) await end(run.program);
      else if (folder !== undefined) await removeRunFolder(folder.path);
      return undefined;
    }
  };

  const begin = (): Run => {
    const { promise: started, resolve } = Promise.withResolvers<Program | undefined>();
    const run: Run = { started, holds: 0 };
    void start(run).then(resolve);
    return run;
  };

  /** Ends `run`, if it's still the one given out. */
  const letGo = async (run: Run): Promise<void> => {
    if (current !== run) return;
    current = undefined;
    clearTimeout(run.idle);
    // With no program yet, it was stopped while its folder was made: it removes that itself.
    const ending = run.program === undefined ? run.started.then(() => undefined) : end(run.program);
    await endings.track(ending);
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
      const before = stops;
      for (;;) {
        const kept = current;
        if (kept === undefined && startFailed.full()) return { status: "start-failed" };
        const run = kept ?? begin();
        current = run;
        const release = holding(run);
        const program = await run.started;
        if (stops !== before) return { status: "stopped" };
        if (program === undefined) {
          if (current === run) current = undefined;
          return { status: "start-failed" };
        }
        const held = heldRun(run, program, release);
        if (kept === undefined) return held;
        const answers = await inTime(ANSWER_MS, program.client.ping()).then(
          () => true,
          () => false,
        );
        // Stopped meanwhile, this run or one that took its place: none is started after it.
        if (stops !== before) return { status: "stopped" };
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
      stops += 1;
      if (current !== undefined) void letGo(current);
      await endings.idle();
    },
  };
}
