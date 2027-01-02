import type { StoredMedia } from "@webforge/pipeline";
import {
  type JobOf,
  type OutcomeOf,
  type PublishPoint,
  type WorkerJob,
  type WorkerJobType,
  workerJobSchema,
} from "../shared/export-worker-protocol.js";
import type { JobProgress } from "../shared/worker-channel-protocol.js";
import { type FromWorker, toWorkerSchema } from "../shared/worker-channel-protocol.js";
import { atMostOnceASecond } from "./once-a-second.js";

/** What a job's handler gets besides the job: the site's bytes, its cancel, its progress. */
export type JobContext = {
  /** The bytes the open site stores under a hash, asked of the main process one at a time (R15). */
  readonly readMedia: (hash: string) => Promise<StoredMedia | undefined>;
  /** Aborted when the main process cancels this job, and only this one. */
  readonly signal: AbortSignal;
  /** Tells the main process how far the job has come (an export, 3.1; a preview's build, #2842). */
  readonly onProgress: (progress: JobProgress) => void;
  /**
   * Tells the main process that the job is still moving, with nothing new to show (#2850). Call it
   * as often as it moves: it's told at most once a second.
   */
  readonly movedOn: () => void;
  /** Tells the main process that a publish is about to pass `point` (#3178). */
  readonly onPoint: (point: PublishPoint) => void;
};

/**
 * A handler for each kind of job `T` the worker takes, all of them unless it says which, answering
 * the outcome `WORKER_JOBS` pairs with it: one that answers another kind's fails to compile. The
 * worker doesn't check its own outcomes; main checks each against its job's.
 */
export type JobHandlers<T extends WorkerJobType = WorkerJobType> = {
  readonly [K in T]: (job: JobOf<K>, context: JobContext) => OutcomeOf<K> | Promise<OutcomeOf<K>>;
};

/**
 * The worker's side of the channel (A14): each message from the main process goes to the job it
 * names, each job to its kind's handler, and everything the job sends back carries its `id`, its
 * outcome or why it has none included. A message that isn't the channel's, or a job the worker
 * doesn't take, is answered as `invalid-job` where it names one, and otherwise left: the main
 * process's channel trusts nothing it didn't ask for either.
 */
export function createJobDispatch<T extends WorkerJobType>(
  handlers: JobHandlers<T>,
  post: (message: FromWorker) => void,
): (raw: unknown) => void {
  const cancels = new Map<number, AbortController>();
  const reads = new Map<number, (blob: StoredMedia | undefined) => void>();
  let nextRead = 0;

  const run = async (id: number, raw: unknown) => {
    const job = workerJobSchema.safeParse(raw);
    // TypeScript can't link the handler looked up to its job; `JobHandlers` types each one.
    const handle = job.success
      ? ((handlers as Partial<Record<WorkerJobType, unknown>>)[job.data.type] as
          | ((each: WorkerJob, context: JobContext) => unknown)
          | undefined)
      : undefined;
    if (!job.success || handle === undefined) {
      post({ message: "failed", id, detail: "invalid-job" });
      return;
    }
    const cancelled = new AbortController();
    cancels.set(id, cancelled);
    const context: JobContext = {
      readMedia: (hash) =>
        new Promise((resolve) => {
          const read = nextRead++;
          reads.set(read, resolve);
          post({ message: "read-blob", id, read, hash });
        }),
      signal: cancelled.signal,
      onProgress: (progress) => post({ message: "progress", id, progress }),
      onPoint: (point) => post({ message: "point", id, point }),
      movedOn: atMostOnceASecond(() => post({ message: "moving", id })),
    };
    try {
      post({ message: "outcome", id, outcome: await handle(job.data, context) });
    } catch {
      post({ message: "failed", id, detail: "unexpected" });
    } finally {
      cancels.delete(id);
    }
  };

  return (raw) => {
    const message = toWorkerSchema.safeParse(raw);
    if (!message.success) return;
    const { data } = message;
    switch (data.message) {
      case "job":
        void run(data.id, data.job);
        return;
      case "cancel":
        cancels.get(data.id)?.abort();
        return;
      case "blob":
        reads.get(data.read)?.(data.blob);
        reads.delete(data.read);
    }
  };
}
