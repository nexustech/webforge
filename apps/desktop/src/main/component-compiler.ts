import { COMPONENT_SOURCE_MAX, createRecentlyUsed } from "@webforge/model";
import { sha256 } from "@webforge/storage/hash";
import type { CompileComponentOutcome } from "../shared/export-worker-protocol.js";
import { createPerMinute } from "../shared/per-minute.js";
import type { AppFeature } from "./app-feature.js";
import { createTurns } from "./in-turn.js";
import { log } from "./log.js";
import { createWorkerChannel, type JobFailure } from "./worker-channel.js";
import type { WorkerProcess } from "./worker-process.js";

/** The component compiler's name, as the system and Electron's events show the process. */
export const COMPONENT_COMPILER = "Webforge component compiler";

/**
 * Why a component has no answer from the compiler. `timeout` and `memory` are the source's doing;
 * `start` (the process couldn't start) and `worker` (it went wrong, or the site closed) aren't.
 */
type CompileFailure = "timeout" | "memory" | "start" | "worker";

type Failed = {
  readonly type: "component-failed";
  readonly reason: CompileFailure;
  /** It ran out of time or memory for the first time: it's tried once more when next asked for. */
  readonly again?: true;
};

/** A component's compiled module, why it's refused, or why there's no answer. */
type ComponentResult = CompileComponentOutcome | Failed;

/** Compiles a site's own components; see {@link createComponentCompiler}. */
export type ComponentCompiler = {
  /**
   * Compiles `source`, or answers at once what's known of it. `afresh`, one that failed is tried
   * again in a new process, whatever is known. Never rejects.
   */
  readonly compile: (
    source: string,
    options?: { readonly afresh?: boolean },
  ) => Promise<ComponentResult>;
  /** Forgets every source, and stops the process: the site has closed. */
  readonly forget: () => void;
};

/** How long the process may take to start and load the compiler, on a slow, busy computer. */
const START_MS = 15_000;

/** How long one compile may take. The longest source took under a second in CI. */
const COMPILE_MS = 5_000;

/** How long the process is kept with nothing to compile: at rest it takes over 100 MB. */
const IDLE_MS = 2 * 60_000;

/** The most compiled code and other answers kept, in characters. */
const KEPT_MAX = 20_000_000;

const failed = (reason: CompileFailure): Failed => ({ type: "component-failed", reason });

/** What's known of one site's components, by the SHA-256 of each one's source. */
const newSite = () => ({
  /** The answers given at once. */
  kept: createRecentlyUsed<ComponentResult>(KEPT_MAX, (result) =>
    result.type === "component-compiled"
      ? result.code.length + JSON.stringify([result.found, result.places]).length
      : JSON.stringify(result).length,
  ),
  /** The sources that have run out of time or memory once. */
  failedOnce: new Set<string>(),
  underWay: new Map<string, Promise<ComponentResult>>(),
});

/** Whose fault a compile without an answer is, or that it may pass in another process. */
function failureOf(reason: JobFailure): CompileFailure | "again" {
  if (reason === "timeout") return "timeout";
  // The process only compiles this source, so its end is the source's doing: out of memory.
  if (reason.startsWith("worker-exit-")) return "memory";
  if (reason === "worker-start-failed") return "start";
  return reason === "closed" || reason === "invalid-job" ? "worker" : "again";
}

/**
 * Compiles a site's own components (6.22, ADR 0028 point 1) in a utility process of their own: a
 * hostile source can hang it or fill its memory, and the canvas's styles, in another, carry on. The
 * process starts at the first compile, and stops after a while without one.
 *
 * - **One at a time,** each timed from when it's sent, so one that ends the process takes no other
 *   with it: those waiting go to the next process.
 * - **Kept in memory only, while the site is open:** compiled code and refusals, which are the
 *   same each time. The compiler and its rules aren't in the key, as they can't change while
 *   Webforge runs; if this were ever stored, they'd have to be.
 * - **A source that ran out of time or memory is tried once more,** when it's next asked for. Then
 *   that answer is given at once, until the source changes, the site closes or it's asked for
 *   `afresh`, as an export or a publish does before it goes on without it (#2163).
 *
 * `onCrash` hears of an exit while nothing was compiling. Only this knows which exits those are:
 * the crash handlers leave the process's `child-process-gone` to it.
 */
export function createComponentCompiler(
  startWorker: (serviceName: string) => WorkerProcess,
  onCrash: (exitCode: number) => void,
): ComponentCompiler {
  let compiling = false;
  /** Whether the process last started has answered, so what goes wrong with it is no failed start. */
  let answered = false;
  const channel = createWorkerChannel(
    () => {
      answered = false;
      return startWorker(COMPONENT_COMPILER);
    },
    (code) => {
      if (!compiling) onCrash(code);
    },
  );
  const inTurn = createTurns();
  // A process that couldn't start: each ask is answered `start` for a minute, without another try.
  const startFailed = createPerMinute(1, () => performance.now());
  let idle: ReturnType<typeof setTimeout> | undefined;
  let site = newSite();

  /** One compile in the process, started if need be. */
  const attempt = async (source: string): Promise<CompileComponentOutcome | JobFailure> => {
    // An empty source first: its answer says the process has started and loaded the compiler, so
    // the source's own time starts there.
    const ready = await channel.run(
      { type: "compile-component", source: "" },
      { timeoutMs: START_MS },
    );
    if (!ready.ok) {
      if (ready.reason === "closed") return "closed";
      return answered ? "unexpected" : "worker-start-failed";
    }
    answered = true;
    compiling = true;
    const result = await channel.run(
      { type: "compile-component", source },
      { timeoutMs: COMPILE_MS },
    );
    compiling = false;
    return result.ok ? result.outcome : result.reason;
  };

  const send = async (source: string, afresh: boolean): Promise<ComponentResult> => {
    // Nothing else is compiling: this is its turn.
    if (afresh) channel.close();
    else if (startFailed.full()) return failed("start");
    let answer = await attempt(source);
    // Once more in a new process, when it was the process that went wrong.
    if (typeof answer === "string" && failureOf(answer) === "again") answer = await attempt(source);
    if (typeof answer !== "string") return answer;
    const reason = failureOf(answer);
    if (reason === "start") startFailed.count();
    return failed(reason === "again" ? "worker" : reason);
  };

  /** Compiles `source` in its turn, and keeps what comes of it for `asker`, if that's still open. */
  const compileInTurn = async (
    source: string,
    key: string,
    asker: typeof site,
    afresh: boolean,
  ) => {
    const result = await inTurn(async () => {
      if (asker !== site) return failed("worker");
      clearTimeout(idle);
      const sent = await send(source, afresh);
      idle = setTimeout(() => channel.close(), IDLE_MS);
      return sent;
    });
    if (asker !== site) return result;
    if (result.type !== "component-failed") {
      asker.kept.set(key, result);
      return result;
    }
    // The reason and no more: never the source, nor what it's called (standards §4).
    log.warn("Webforge could not compile a site's own component", { reason: result.reason });
    if (result.reason === "timeout" || result.reason === "memory") {
      if (!asker.failedOnce.has(key)) {
        asker.failedOnce.add(key);
        return { ...result, again: true } as const;
      }
      asker.kept.set(key, result);
    }
    return result;
  };

  return {
    compile: async (source, { afresh = false } = {}) => {
      // The compiler's own first check, made here so a longer one is never hashed or sent.
      if (source.length > COMPONENT_SOURCE_MAX) {
        return { type: "component-refused", refusals: [{ reason: "too-long" }] };
      }
      const key = sha256(source);
      const { kept, underWay } = site;
      const known = kept.get(key);
      if (known !== undefined && !(afresh && known.type === "component-failed")) return known;
      // One asked for afresh isn't the one under way, which may be the try that fails.
      const asking = afresh ? `${key} afresh` : key;
      const same = underWay.get(asking);
      if (same !== undefined) return same;
      const result = compileInTurn(source, key, site, afresh).finally(() =>
        underWay.delete(asking),
      );
      underWay.set(asking, result);
      return result;
    },
    forget: () => {
      // What's still to come of a compile stays with the site that asked.
      site = newSite();
      clearTimeout(idle);
      channel.close();
    },
  };
}

/** The compiler as a feature: what it knows of a site's components goes as the site closes. */
export function componentCompilerFeature(compiler: ComponentCompiler): AppFeature {
  return { site: { closed: compiler.forget } };
}
