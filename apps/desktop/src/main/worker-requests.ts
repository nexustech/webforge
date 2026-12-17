import type { JobOf, OutcomeOf, WorkerJobType } from "../shared/export-worker-protocol.js";
import { createWorkerChannel, type JobResult, type WorkerChannel } from "./worker-channel.js";
import type { WorkerProcess } from "./worker-process.js";

/**
 * Sends jobs to one long-lived utility process through a {@link createWorkerChannel}, so a job
 * costs no process start (the canvas CSS of 1.12, the Media thumbnails of 1.16). Each answer is
 * validated against its job's outcome (`WORKER_JOBS`). A job resolves `null` on a timeout (the
 * stuck worker is stopped and replaced on the next job), when its worker exits, or when no valid
 * answer comes: nothing unexpected is trusted. `run` sends a job the same way and says why one
 * failed, for a caller that tells a failure worth trying again from one that isn't (#2595); it may
 * give the job a shorter time than the others. `T`
 * names the kinds of job this worker takes, so one it doesn't take fails to compile, and each
 * job's answer is typed as its own kind's outcome. `start` starts the worker before the first job
 * (see {@link WorkerChannel.start}).
 */
export function createWorkerRequests<T extends WorkerJobType>(
  startWorker: () => WorkerProcess,
  timeoutMs: number,
): (<K extends T>(job: JobOf<K>) => Promise<OutcomeOf<K> | null>) &
  Pick<WorkerChannel, "start"> & {
    readonly run: <K extends T>(
      job: JobOf<K>,
      jobTimeoutMs?: number,
    ) => Promise<JobResult<OutcomeOf<K>>>;
  } {
  const channel = createWorkerChannel(startWorker);
  const run = <K extends T>(job: JobOf<K>, jobTimeoutMs = timeoutMs) =>
    channel.run(job, { timeoutMs: jobTimeoutMs });
  const request = async <K extends T>(job: JobOf<K>): Promise<OutcomeOf<K> | null> => {
    const result = await run(job);
    return result.ok ? result.outcome : null;
  };
  return Object.assign(request, { start: () => channel.start(), run });
}
