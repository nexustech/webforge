import { COMPONENT_SOURCE_MAX } from "@webforge/model";
import { createRecentlyUsed } from "@webforge/pipeline/light";
import { sha256 } from "@webforge/storage/hash";
import type { CompileComponentOutcome } from "../shared/export-worker-protocol.js";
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

type Failed = { readonly type: "component-failed"; readonly reason: CompileFailure };

/** A component's compiled module, why it's refused, or why there's no answer. */
type ComponentResult = CompileComponentOutcome | Failed;

/** Compiles a site's own components; see {@link createComponentCompiler}. */
export type ComponentCompiler = {
  /** Compiles `source`, or answers at once what's known of it. Never rejects. */
  readonly compile: (source: string) => Promise<ComponentResult>;
  /** Forgets every source, and stops the process: the site has closed. */
  readonly forget: () => void;
};

/** How long the process may take to start and load the compiler, on a slow, busy computer. */
const START_MS = 15_000;

/** How long one compile may take. The longest source took under a second in CI. */
const COMPILE_MS = 5_000;

/** How long the process is kept with nothing to compile: at rest it takes over 100 MB. */
const IDLE_MS = 2 * 60_000;

/** How long after a failed start each ask is answered `start`, without waiting for another. */
const START_AGAIN_MS = 60_000;

/** The most compiled code and refusals kept, in characters. */
const KEPT_MAX = 20_000_000;

/** The most sources remembered for running out of time or memory. */
const FAILING_MAX = 1_000;

const failed = (reason: CompileFailure): Failed => ({ type: "component-failed", reason });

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
 * - **Kept in memory only, by the source's SHA-256:** compiled code and refusals, which are the
 *   same each time. The compiler and its rules aren't in the key, as they can't change while
 *   Webforge runs; if this were ever stored, they'd have to be.
 * - **A source that ran out of time or memory is tried once more,** when it's next asked for. Then
 *   that answer is given at once, until the source changes or the site closes.
 *
 * `onCrash` hears of an exit while nothing was compiling. Only this knows which exits those are:
 * the crash handlers leave the process's `child-process-gone` to it.
 */
export function createComponentCompiler(
  startWorker: () => WorkerProcess,
  onCrash: (exitCode: number) => void,
): ComponentCompiler {
  let compiling = false;
  const channel = createWorkerChannel(() => {
    const started = startWorker();
    let stopped = false;
    // Before the channel's own listener, which ends the compile under way.
    started.on("exit", (code) => {
      if (!stopped && !compiling) onCrash(code);
    });
    return {
      postMessage: (message) => started.postMessage(message),
      on: started.on.bind(started) as WorkerProcess["on"],
      kill: () => {
        stopped = true;
        return started.kill();
      },
    };
  });
  const inTurn = createTurns();
  const kept = createRecentlyUsed<CompileComponentOutcome>(KEPT_MAX, (outcome) =>
    outcome.type === "component-compiled" ? outcome.code.length : JSON.stringify(outcome).length,
  );
  const failing = createRecentlyUsed<{ readonly times: number; readonly answer: Failed }>(
    FAILING_MAX,
    () => 1,
  );
  const underWay = new Map<string, Promise<ComponentResult>>();
  let startFailedAt = Number.NEGATIVE_INFINITY;
  let idle: ReturnType<typeof setTimeout> | undefined;
  // Another object for each site, so a compile asked for by one that has closed is told apart.
  let site = {};

  /** One compile in the process, started if need be. */
  const attempt = async (source: string): Promise<CompileComponentOutcome | JobFailure> => {
    // An empty source first: its answer says the process has started and loaded the compiler, so
    // the source's own time starts there.
    const ready = await channel.run(
      { type: "compile-component", source: "" },
      { timeoutMs: START_MS },
    );
    if (!ready.ok) return ready.reason === "closed" ? "closed" : "worker-start-failed";
    compiling = true;
    const result = await channel.run(
      { type: "compile-component", source },
      { timeoutMs: COMPILE_MS },
    );
    compiling = false;
    return result.ok ? result.outcome : result.reason;
  };

  const send = async (source: string): Promise<ComponentResult> => {
    if (performance.now() - startFailedAt < START_AGAIN_MS) return failed("start");
    let answer = await attempt(source);
    // Once more in a new process, when it was the process that went wrong.
    if (typeof answer === "string" && failureOf(answer) === "again") answer = await attempt(source);
    if (typeof answer !== "string") return answer;
    const reason = failureOf(answer);
    if (reason === "start") startFailedAt = performance.now();
    return failed(reason === "again" ? "worker" : reason);
  };

  /** Compiles `source` in its turn, and keeps what comes of it for `asker`, if that's still open. */
  const compileInTurn = async (source: string, key: string, asker: object) => {
    const result = await inTurn(async () => {
      if (asker !== site) return failed("worker");
      clearTimeout(idle);
      const sent = await send(source);
      clearTimeout(idle);
      idle = setTimeout(() => channel.close(), IDLE_MS);
      return sent;
    });
    if (asker !== site) return result;
    if (result.type !== "component-failed") {
      kept.set(key, result);
      return result;
    }
    // The reason and no more: never the source, nor what it's called (standards §4).
    log.warn("Webforge could not compile a site's own component", { reason: result.reason });
    if (result.reason === "timeout" || result.reason === "memory") {
      failing.set(key, { times: (failing.get(key)?.times ?? 0) + 1, answer: result });
    }
    return result;
  };

  return {
    compile: async (source) => {
      // The compiler's own first check, made here so a longer one is never hashed or sent.
      if (source.length > COMPONENT_SOURCE_MAX) {
        return { type: "component-refused", refusals: [{ reason: "too-long" }] };
      }
      const key = sha256(source);
      const known = kept.get(key);
      if (known !== undefined) return known;
      const failure = failing.get(key);
      if (failure !== undefined && failure.times > 1) return failure.answer;
      const asked = underWay.get(key);
      if (asked !== undefined) return asked;
      const result = compileInTurn(source, key, site).finally(() => {
        if (underWay.get(key) === result) underWay.delete(key);
      });
      underWay.set(key, result);
      return result;
    },
    forget: () => {
      site = {};
      kept.clear();
      failing.clear();
      underWay.clear();
      clearTimeout(idle);
      channel.close();
    },
  };
}

/** The compiler as a feature: what it knows of a site's components goes as the site closes. */
export function componentCompilerFeature(compiler: ComponentCompiler): AppFeature {
  return { site: { closed: compiler.forget } };
}
