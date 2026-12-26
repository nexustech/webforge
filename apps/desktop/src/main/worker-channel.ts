import { workerCrashSchema } from "../shared/error-details.js";
import {
  type JobOf,
  type OutcomeOf,
  WORKER_JOBS,
  type WorkerJobType,
} from "../shared/export-worker-protocol.js";
import type { JobProgress } from "../shared/worker-channel-protocol.js";
import { fromWorkerSchema, type ToWorker } from "../shared/worker-channel-protocol.js";
import type { WorkerProcess } from "./worker-process.js";

/** Why a job gave no outcome: the channel's own reasons, or the worker's (`invalid-job`, `unexpected`). */
export type JobFailure =
  | "worker-start-failed"
  | "worker-unreachable"
  | "timeout"
  | "invalid-worker-message"
  | "invalid-job"
  | "unexpected"
  | "closed"
  | `worker-exit-${number}`;

/** What came of a job: its outcome, checked against its kind's schema, or why there is none. */
export type JobResult<O> =
  | { readonly ok: true; readonly outcome: O }
  | { readonly ok: false; readonly reason: JobFailure };

/** The bytes and type the open site stores under a hash, or none. */
export type ReadMedia = (
  hash: string,
) => Promise<{ readonly data: Uint8Array; readonly mime: string } | undefined>;

/**
 * How long a job may go on before it fails and the worker is stopped (a stuck codec, say), as one
 * of two limits. `idleMs` is for a job that tells its progress and may rightly take hours, as a
 * large site's export or publish does (#2842, #2850): only one that has stopped moving ends. Every
 * long stage of such a job has to report, or a healthy one ends too. `timeoutMs`, over the whole
 * job, is for the rest: short jobs that report nothing.
 */
type JobLimit =
  | { readonly timeoutMs: number; readonly idleMs?: never }
  | {
      /**
       * How long it may go without a message of its own: its progress, that it's moving, or a read
       * it asks for.
       */
      readonly idleMs: number;
      readonly timeoutMs?: never;
    };

/**
 * How long an export, a publish or a preview's build may go without moving (#2842, #2850): several
 * times what the slowest picture takes, all its sizes made in one step, on a computer from 2018
 * (134 s), or what Netlify gets to make a deploy ready (2 minutes).
 */
export const BUILD_IDLE_MS = 10 * 60_000;

/** How one job runs: how long it may take, and what it may ask for. */
type JobOptions = JobLimit & {
  /** Cancels it: the worker is told, and the job ends with what the worker answers. */
  readonly signal?: AbortSignal | undefined;
  /** Told how far it has come (an export, 3.1; a publish, 4.5). */
  readonly onProgress?: ((progress: JobProgress) => void) | undefined;
  /** Reads the bytes it asks for, one at a time (R15); none are there without it. */
  readonly readMedia?: ReadMedia | undefined;
};

/**
 * How many steps an idle limit is counted in, each started as the last one ends. A computer that
 * sleeps finds its timer overdue on waking, so one timer for the whole limit would end an export
 * that was going well; a step in its place is all a sleep can use up.
 */
const IDLE_STEPS = 10;

/** Calls `over` once `limit` is reached, unless stopped; `moved` starts an idle limit again. */
function startLimit(limit: JobLimit, over: () => void) {
  let timer: ReturnType<typeof setTimeout>;
  const { idleMs } = limit;
  if (idleMs === undefined) {
    timer = setTimeout(over, limit.timeoutMs);
    return { moved: () => {}, stop: () => clearTimeout(timer) };
  }
  const step = (left: number) => {
    timer = setTimeout(() => (left > 1 ? step(left - 1) : over()), idleMs / IDLE_STEPS);
  };
  step(IDLE_STEPS);
  return {
    moved: () => {
      clearTimeout(timer);
      step(IDLE_STEPS);
    },
    stop: () => clearTimeout(timer),
  };
}

/** Jobs for one long-lived utility process; see {@link createWorkerChannel}. */
export type WorkerChannel = {
  /**
   * Sends `job`, and resolves with its outcome or why it has none. Never rejects. The outcome is
   * checked against what `WORKER_JOBS` pairs with the job's kind: anything else, another kind's
   * outcome included, fails the job and stops the worker.
   */
  run<T extends WorkerJobType>(
    job: JobOf<T>,
    options: JobOptions,
  ): Promise<JobResult<OutcomeOf<T>>>;
  /**
   * Starts the worker now, without a job, so the first job doesn't wait for it (#894). One that
   * can't start, or exits meanwhile, is started again by the next job, as after any exit.
   */
  start(): void;
  /** Stops the worker; the jobs under way end as `closed`. The next job starts a new one. */
  close(): void;
};

/** A job sent and not yet answered. */
type Pending = {
  readonly worker: WorkerProcess;
  /** The job's kind, whose outcome its answer must be. */
  readonly type: WorkerJobType;
  readonly options: JobOptions;
  /** Starts its idle limit again, if that's the limit it has: the worker has got further. */
  moved(): void;
  finish(result: JobResult<unknown>): void;
};

/**
 * One way to the main process's utility processes (A14): the export's, the preview's, the canvas
 * styles' and the thumbnails'. The worker starts with the first job and again after it exits or is
 * stopped, so a job costs no process start while it runs. Each job gets an `id`, and what the
 * worker sends for it (its outcome, its progress, its reads of the site's bytes) is matched to it
 * by that id. Nothing the worker sends is trusted: an outcome its job's schema doesn't take, or a
 * message that isn't the channel's, fails the job and stops the worker, as do a timeout and an
 * exit, which fail the worker's other jobs too. A worker's crash report is left to the crash
 * handlers (R3); `onUnaskedExit` hears of an exit the channel didn't ask for, before the jobs under
 * way end, for a client that judges those itself.
 */
export function createWorkerChannel(
  startWorker: () => WorkerProcess,
  onUnaskedExit?: (exitCode: number) => void,
): WorkerChannel {
  let worker: WorkerProcess | undefined;
  let nextId = 0;
  const pending = new Map<number, Pending>();

  /** Fails every job sent to `stopped`. */
  const failAll = (stopped: WorkerProcess, reason: JobFailure) => {
    for (const job of [...pending.values()]) {
      if (job.worker === stopped) job.finish({ ok: false, reason });
    }
  };
  /** Stops `stopping`, failing its jobs as `reason`, so the next job starts a fresh worker. */
  const discard = (stopping: WorkerProcess, reason: JobFailure) => {
    if (worker === stopping) worker = undefined;
    failAll(stopping, reason);
    stopping.kill();
  };
  /** Sends `message`; a worker that can't take it any more is replaced. */
  const send = (to: WorkerProcess, message: ToWorker) => {
    try {
      to.postMessage(message);
      return true;
    } catch {
      discard(to, "worker-unreachable");
      return false;
    }
  };

  const listen = (started: WorkerProcess) => {
    started.on("message", (raw) => {
      if (workerCrashSchema.safeParse(raw).success) return;
      const message = fromWorkerSchema.safeParse(raw);
      const job = message.success ? pending.get(message.data.id) : undefined;
      if (!message.success || (job !== undefined && job.worker !== started)) {
        discard(started, "invalid-worker-message");
        return;
      }
      // Of a job that has ended (a timeout, a cancel answered): nothing is left to tell.
      if (job === undefined) return;
      const { data } = message;
      switch (data.message) {
        case "outcome": {
          const outcome = WORKER_JOBS[job.type].outcome.safeParse(data.outcome);
          if (outcome.success) job.finish({ ok: true, outcome: outcome.data });
          else discard(started, "invalid-worker-message");
          return;
        }
        case "failed":
          job.finish({ ok: false, reason: data.detail });
          return;
        case "progress":
          job.moved();
          job.options.onProgress?.(data.progress);
          return;
        case "moving":
          job.moved();
          return;
        case "read-blob": {
          job.moved();
          // A failed read is a missing file: the build leaves it out, with a warning.
          const read = job.options.readMedia?.(data.hash) ?? Promise.resolve(undefined);
          void read
            .catch(() => undefined)
            .then((blob) => {
              if (pending.get(data.id) !== job || worker !== started) return;
              // Only the bytes and their type: the worker's schema takes nothing else.
              send(started, {
                message: "blob",
                id: data.id,
                read: data.read,
                ...(blob === undefined ? {} : { blob: { data: blob.data, mime: blob.mime } }),
              });
            });
        }
      }
    });
    started.on("exit", (code) => {
      // One stopped on purpose (`discard`) isn't the channel's any more.
      if (worker === started) {
        worker = undefined;
        onUnaskedExit?.(code);
      }
      failAll(started, `worker-exit-${code}`);
    });
  };

  /** The worker, started with its listeners on first use. */
  const ready = (): WorkerProcess => {
    if (worker !== undefined) return worker;
    const started = startWorker();
    worker = started;
    listen(started);
    return started;
  };

  return {
    run<T extends WorkerJobType>(
      job: JobOf<T>,
      options: JobOptions,
    ): Promise<JobResult<OutcomeOf<T>>> {
      return new Promise((resolve) => {
        let target: WorkerProcess;
        try {
          target = ready();
        } catch {
          // The worker couldn't start: this job fails, and the next one tries again.
          resolve({ ok: false, reason: "worker-start-failed" });
          return;
        }
        const id = nextId++;
        const cancel = () => {
          send(target, { message: "cancel", id });
        };
        const limit = startLimit(options, () => {
          finish({ ok: false, reason: "timeout" });
          discard(target, "timeout");
        });
        const finish = (result: JobResult<unknown>) => {
          if (pending.get(id)?.finish !== finish) return;
          pending.delete(id);
          limit.stop();
          options.signal?.removeEventListener("abort", cancel);
          // Checked against `WORKER_JOBS[job.type]`'s outcome as it came (`listen`).
          resolve(result as JobResult<OutcomeOf<T>>);
        };
        pending.set(id, { worker: target, type: job.type, options, moved: limit.moved, finish });
        if (!send(target, { message: "job", id, job })) return;
        if (options.signal?.aborted === true) cancel();
        else options.signal?.addEventListener("abort", cancel, { once: true });
      });
    },
    start() {
      try {
        ready();
      } catch {
        // The first job tries again, and fails as `worker-start-failed` if it can't either.
      }
    },
    close() {
      if (worker !== undefined) discard(worker, "closed");
    },
  };
}
