import { createRecentlyUsed } from "@webforge/model";
import { sha256 } from "@webforge/storage/hash";
import type { JobOf, OutcomeOf } from "../shared/export-worker-protocol.js";
import { createPerMinute } from "../shared/per-minute.js";
import { createTurns } from "./in-turn.js";
import { log } from "./log.js";
import { createWorkerChannel, type JobFailure } from "./worker-channel.js";
import type { WorkerProcess } from "./worker-process.js";

/** The processes' names, as the system and Electron's events show each. */
export const COMPONENT_COMPILER = "Webforge component compiler";
export const COMPONENT_TYPE_CHECK = "Webforge component type check";

/** The jobs whose whole work is one component's source. */
type TextJobType = "compile-component" | "check-types";

/**
 * Why a source has no answer. `timeout` and `memory` are the source's doing; `start` (the process
 * couldn't start) and `worker` (it went wrong, was stopped, or the site closed) aren't.
 */
export type TextFailure = {
  readonly type: "failed";
  readonly reason: "timeout" | "memory" | "start" | "worker";
  /** It ran out of time or memory for the first time: it's tried once more when next asked for. */
  readonly again?: true;
};

/** What came of a source: the process's answer, or why there's none. */
type TextResult<T extends TextJobType> = OutcomeOf<T> | TextFailure;

/** What a process is for, and what it may take. */
export type TextProcessOptions<T extends TextJobType> = {
  readonly serviceName: string;
  /** The job a source is sent as. An empty one is answered as soon as the process is ready. */
  readonly job: (source: string) => JobOf<T>;
  /** How long one source may take. */
  readonly runMs: number;
  /** Whether one that ran out of time or memory is tried once more, when it's next asked for. */
  readonly triedTwice: boolean;
  /** About how many characters an answer takes to keep. */
  readonly sizeOf: (outcome: OutcomeOf<T>) => number;
  /** What the log says when a source has no answer: never the source, nor what it's called. */
  readonly failed: string;
};

/** See {@link createTextProcess}. */
export type TextProcess<T extends TextJobType> = {
  /**
   * What the process makes of `source`, or at once what's known of it. `afresh`, one that failed is
   * tried again in a new process, whatever is known. Given up on with `signal` before it's
   * sent, it never is. Never rejects.
   */
  readonly run: (
    source: string,
    options?: { readonly afresh?: boolean; readonly signal?: AbortSignal | undefined },
  ) => Promise<TextResult<T>>;
  /** Starts the process now, so the first source doesn't wait for it. */
  readonly start: () => void;
  /** Stops the process if it's reading a source, and not if it's still starting for one. */
  readonly stopReading: () => void;
  /** Stops the process. What's under way is answered `worker`, and isn't remembered. */
  readonly stop: () => void;
  /** Forgets every source, and stops the process: the site has closed. */
  readonly forget: () => void;
};

/** How long the process may take to start and load what it needs, on a slow, busy computer. */
const START_MS = 15_000;

/** How long the process is kept with nothing to do: at rest it takes over 100 MB. */
const IDLE_MS = 2 * 60_000;

/** The most answers kept, in characters. */
const KEPT_MAX = 20_000_000;

const failed = (reason: TextFailure["reason"]): TextFailure => ({ type: "failed", reason });

const isFailed = (result: { readonly type: string }): result is TextFailure =>
  result.type === "failed";

/** A source that waits its turn, or has it. */
type UnderWay<T extends TextJobType> = {
  readonly result: Promise<TextResult<T>>;
  /** Whoever asked has given up on it, so nobody else may wait for its answer. */
  readonly givenUp: () => boolean;
};

/** What's known of one site's components, by the SHA-256 of each one's source. */
const newSite = <T extends TextJobType>(sizeOf: TextProcessOptions<T>["sizeOf"]) => ({
  /** The answers given at once. */
  kept: createRecentlyUsed<TextResult<T>>(KEPT_MAX, (result) =>
    isFailed(result) ? JSON.stringify(result).length : sizeOf(result),
  ),
  /** The sources that have run out of time or memory once. */
  failedOnce: new Set<string>(),
  underWay: new Map<string, UnderWay<T>>(),
});

/** Whose fault a source without an answer is, or that it may pass in another process. */
function failureOf(reason: JobFailure): TextFailure["reason"] | "again" {
  if (reason === "timeout") return "timeout";
  // The process only has this source, so its end is the source's doing: out of memory.
  if (reason.startsWith("worker-exit-")) return "memory";
  if (reason === "worker-start-failed") return "start";
  return reason === "closed" || reason === "invalid-job" ? "worker" : "again";
}

/**
 * Runs one component's source at a time in a utility process of its own, which only reads it
 * (ADR 0028): a hostile one can hang it or fill its memory, and everything else carries on. The
 * process starts at the first source, and stops after a while without one.
 *
 * - **One at a time,** each timed from when it's sent, so one that ends the process takes no other
 *   with it: those waiting go to the next process.
 * - **Kept in memory only, while the site is open:** the answers, which are the same each time. What
 *   makes them isn't in the key, as it can't change while Webforge runs; if this were ever stored,
 *   it'd have to be.
 * - **A source that ran out of time or memory** isn't sent again, or is once (`triedTwice`): then
 *   that answer is given at once, until the source changes, the site closes or it's asked for
 *   `afresh`.
 *
 * `onCrash` hears of an exit while nothing was being read. Only this knows which exits those are:
 * the crash handlers leave the process's `child-process-gone` to it.
 */
export function createTextProcess<T extends TextJobType>(
  { serviceName, job, runMs, triedTwice, sizeOf, failed: said }: TextProcessOptions<T>,
  startWorker: (serviceName: string) => WorkerProcess,
  onCrash: (exitCode: number) => void,
): TextProcess<T> {
  let reading = false;
  /** Whether the process last started has answered, so what goes wrong with it is no failed start. */
  let answered = false;
  const channel = createWorkerChannel(
    () => {
      answered = false;
      return startWorker(serviceName);
    },
    (code) => {
      if (!reading) onCrash(code);
    },
  );
  const inTurn = createTurns();
  // A process that couldn't start: each ask is answered `start` for a minute, without another try.
  const startFailed = createPerMinute(1, () => performance.now());
  let idle: ReturnType<typeof setTimeout> | undefined;
  let site = newSite<T>(sizeOf);

  const stop = () => {
    clearTimeout(idle);
    channel.close();
  };
  const stopLater = () => {
    clearTimeout(idle);
    idle = setTimeout(stop, IDLE_MS);
  };

  /** One source in the process, started if need be. */
  const attempt = async (
    source: string,
    signal?: AbortSignal,
  ): Promise<OutcomeOf<T> | JobFailure> => {
    // An empty source first: its answer says the process has started and loaded what it needs, so
    // the source's own time starts there.
    const ready = await channel.run<T>(job(""), { timeoutMs: START_MS });
    if (!ready.ok) {
      if (ready.reason === "closed") return "closed";
      return answered ? "unexpected" : "worker-start-failed";
    }
    answered = true;
    if (signal?.aborted) return "closed";
    reading = true;
    const result = await channel.run<T>(job(source), { timeoutMs: runMs });
    reading = false;
    return result.ok ? result.outcome : result.reason;
  };

  const send = async (
    source: string,
    afresh: boolean,
    signal?: AbortSignal,
  ): Promise<TextResult<T>> => {
    // Nothing else is being read: this is its turn.
    if (afresh) channel.close();
    else if (startFailed.full()) return failed("start");
    let answer = await attempt(source, signal);
    // Once more in a new process, when it was the process that went wrong.
    if (typeof answer === "string" && failureOf(answer) === "again") {
      answer = await attempt(source, signal);
    }
    if (typeof answer !== "string") return answer;
    const reason = failureOf(answer);
    if (reason === "start") startFailed.count();
    return failed(reason === "again" ? "worker" : reason);
  };

  /** Sends `source` in its turn, and keeps what comes of it for `asker`, if that's still open. */
  const runInTurn = async (
    source: string,
    key: string,
    asker: typeof site,
    { afresh = false, signal }: { afresh?: boolean; signal?: AbortSignal | undefined },
  ): Promise<TextResult<T>> => {
    let sentOne = false;
    const inItsTurn = async () => {
      if (asker !== site) return failed("worker");
      const since = afresh ? undefined : asker.kept.get(key);
      if (since !== undefined) return since;
      sentOne = true;
      clearTimeout(idle);
      const sent = await send(source, afresh, signal);
      stopLater();
      return sent;
    };
    const result = await inTurn<TextResult<T>>(
      inItsTurn,
      signal === undefined ? undefined : { signal, answer: () => failed("worker") },
    );
    if (asker !== site) return result;
    if (!isFailed(result)) {
      asker.kept.set(key, result);
      return result;
    }
    // Given up on, and stopped for that: nothing went wrong.
    if (!sentOne || (signal?.aborted && result.reason === "worker")) return result;
    log.warn(said, { reason: result.reason });
    if (result.reason === "timeout" || result.reason === "memory") {
      if (triedTwice && !asker.failedOnce.has(key)) {
        asker.failedOnce.add(key);
        return { ...result, again: true };
      }
      asker.kept.set(key, result);
    }
    return result;
  };

  return {
    run: async (source, options = {}) => {
      const { afresh = false } = options;
      const key = sha256(source);
      const { kept, underWay } = site;
      const known = kept.get(key);
      if (known !== undefined && !(afresh && isFailed(known))) return known;
      // One asked for afresh isn't the one under way, which may be the try that fails.
      const asking = afresh ? `${key} afresh` : key;
      const same = underWay.get(asking);
      if (same !== undefined && !same.givenUp()) return same.result;
      const result = runInTurn(source, key, site, options).finally(() => {
        if (underWay.get(asking) === mine) underWay.delete(asking);
      });
      const mine = { result, givenUp: () => options.signal?.aborted ?? false };
      underWay.set(asking, mine);
      return result;
    },
    start: () => {
      if (startFailed.full()) return;
      channel.start();
      stopLater();
    },
    stopReading: () => {
      if (reading) channel.close();
    },
    stop,
    forget: () => {
      // What's still to come of a source stays with the site that asked.
      site = newSite<T>(sizeOf);
      stop();
    },
  };
}
