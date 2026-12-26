import type { PreviewJob, PreviewOutcome } from "../../shared/export-worker-protocol.js";
import { type BuildProgress, buildProgressSchema } from "../../shared/ipc/site.js";
import { BUILD_IDLE_MS, createWorkerChannel, type ReadMedia } from "../worker-channel.js";
import type { WorkerProcess } from "../worker-process.js";

/** What the preview builder reads and tells; see {@link createPreviewBuilder}. */
export type PreviewBuilderOptions = {
  /** The bytes and type the open site stores under a hash, as the worker asks for them (R15). */
  readonly readMedia: ReadMedia;
  /** Told each build's validated outcome, in the order they finish. */
  readonly onBuilt: (outcome: PreviewOutcome) => void;
  /** Told each step of a build whose job asks for them (`everyStep`, #2909). */
  readonly onProgress?: ((progress: BuildProgress) => void) | undefined;
  /** How long a build may go without progress. */
  readonly idleMs?: number;
};

/** Builds the open site for the preview server in a worker of its own (3.2). */
export type PreviewBuilder = {
  /**
   * Builds `job` once the build under way is done. A job still waiting is replaced: an edit made
   * while a build runs is built once, with every edit before it, never one by one.
   */
  request(job: PreviewJob): void;
  /** Whether a build is under way, or waiting: its outcome is still to come. */
  busy(): boolean;
  /** Stops the worker, and what it kept in memory goes with it: the site or its preview closed. */
  close(): void;
};

/**
 * Builds previews in a utility process kept while the preview is open, so its pipeline keeps the
 * pages it rendered, the images it encoded and its stylesheet for the next build (3.1), and its
 * last build's files, to answer with only what changed. One build at a time, through a
 * {@link createWorkerChannel}, the latest waiting job next. A worker that exits, answers with
 * anything unexpected or stops moving fails that build and is replaced for the next, which then
 * answers with every file (`full`).
 */
export function createPreviewBuilder(
  startWorker: () => WorkerProcess,
  options: PreviewBuilderOptions,
): PreviewBuilder {
  const idleMs = options.idleMs ?? BUILD_IDLE_MS;
  const channel = createWorkerChannel(startWorker);
  let building = false;
  let waiting: PreviewJob | undefined;
  let closed = false;

  const next = () => {
    if (closed || building || waiting === undefined) return;
    const job = waiting;
    waiting = undefined;
    building = true;
    const { readMedia, onProgress } = options;
    void channel
      .run(job, {
        idleMs,
        readMedia,
        // A build's own stages: the worker sends nothing else for a preview.
        onProgress: (progress) => {
          if (job.everyStep !== true) return;
          const own = buildProgressSchema.safeParse(progress);
          if (own.success) onProgress?.(own.data);
        },
      })
      .then((result) => {
        building = false;
        if (closed) return;
        options.onBuilt(
          result.ok ? result.outcome : { type: "preview-failed", detail: result.reason },
        );
        next();
      });
  };

  return {
    request(job) {
      if (closed) return;
      waiting = job;
      next();
    },
    busy: () => building || waiting !== undefined,
    close() {
      closed = true;
      waiting = undefined;
      channel.close();
    },
  };
}
