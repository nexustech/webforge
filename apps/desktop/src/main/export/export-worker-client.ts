import type {
  ExportJob,
  ExportOutcome,
  PublishJob,
  PublishOutcome,
} from "../../shared/export-worker-protocol.js";
import { type PublishProgress, publishProgressSchema } from "../../shared/ipc/publish.js";
import { type ExportProgress, exportProgressSchema } from "../../shared/ipc/site.js";
import {
  BUILD_IDLE_MS,
  createWorkerChannel,
  type JobFailure,
  type ReadMedia,
} from "../worker-channel.js";
import type { WorkerProcess } from "../worker-process.js";

/** What the export worker can ask of the main process during one export, and how it's cancelled. */
export type ExportOptions = {
  /**
   * The bytes and type the open site stores under a hash, for the image or document the build has
   * reached (R15): read one at a time, as the worker asks, so main never holds them all.
   */
  readonly readMedia: ReadMedia;
  /**
   * Cancels the export: the worker stops before its next image or page and writes nothing. One
   * still waiting its turn ends at once, and the worker never hears of it (#2850).
   */
  readonly signal?: AbortSignal | undefined;
  /** Told how far the export has come, as the worker reaches each stage (3.1). */
  readonly onProgress?: ((progress: ExportProgress) => void) | undefined;
};

/** An export the worker gave no outcome for. */
const exportFailed = (detail: JobFailure): ExportOutcome => ({
  type: "failed",
  code: "build-failed",
  detail,
});

/** A publish the worker gave no outcome for. */
const publishFailed = (detail: JobFailure): PublishOutcome => ({
  type: "failed",
  code: "failed",
  detail,
});

/** Runs exports of the open site in one utility process; see {@link createExportRunner}. */
export type ExportRunner = {
  /** Runs `job` once the exports before it are done, and resolves with its validated outcome. */
  run(job: ExportJob, options: ExportOptions): Promise<ExportOutcome>;
  /**
   * Publishes `job` in the same worker, once the jobs before it are done (ADR 0018 §1): the build
   * it has cached serves a publish too.
   */
  publish(
    job: PublishJob,
    options: Omit<ExportOptions, "onProgress"> & {
      readonly onProgress?: ((progress: PublishProgress) => void) | undefined;
    },
  ): Promise<PublishOutcome>;
  /**
   * Stops the worker, and its images cached in memory go with it: the site is closing (R15). The
   * jobs waiting their turn end as the one under way does, and start no worker (#2850).
   */
  close(): void;
  /**
   * Resolves once no export or publish is running or waiting, at once if none is: work that can
   * wait, such as Media's thumbnails made in the background (#1682), leaves them the computer.
   */
  whenIdle(): Promise<void>;
};

/**
 * Runs exports in a utility process kept while the site is open, so the images it encoded stay
 * cached in its memory for the next export (R15), and nothing about them is kept on disk. Exports
 * and publishes run one at a time, through a {@link createWorkerChannel}. A worker that exits,
 * answers with anything unexpected or stops moving for `idleMs` (e.g. a codec stuck on a corrupt
 * image) fails that job and is replaced for the next, so the main process never trusts its messages
 * blindly and an export never hangs forever.
 */
export function createExportRunner(
  startWorker: () => WorkerProcess,
  limits: {
    /** How long an export or a publish may go without moving. */
    readonly idleMs?: number;
  } = {},
): ExportRunner {
  const { idleMs = BUILD_IDLE_MS } = limits;
  const channel = createWorkerChannel(startWorker);
  let queue: Promise<unknown> = Promise.resolve();
  /** Exports and publishes running or waiting. */
  let pending = 0;
  /** Ends each job still waiting its turn, as the site closing ends it. */
  const waiting = new Set<() => void>();

  const runOne = async (job: ExportJob, options: ExportOptions): Promise<ExportOutcome> => {
    const result = await channel.run(job, {
      idleMs,
      signal: options.signal,
      // An export's own stages: the worker sends nothing else for an export.
      onProgress: (progress) => {
        const own = exportProgressSchema.safeParse(progress);
        if (own.success) options.onProgress?.(own.data);
      },
      readMedia: options.readMedia,
    });
    return result.ok ? result.outcome : exportFailed(result.reason);
  };

  const publishOne = async (
    job: PublishJob,
    options: Parameters<ExportRunner["publish"]>[1],
  ): Promise<PublishOutcome> => {
    const result = await channel.run(job, {
      idleMs,
      signal: options.signal,
      // A publish's own stages: the worker sends nothing else for a publish.
      onProgress: (progress) => {
        const own = publishProgressSchema.safeParse(progress);
        if (own.success) options.onProgress?.(own.data);
      },
      readMedia: options.readMedia,
    });
    return result.ok ? result.outcome : publishFailed(result.reason);
  };

  /**
   * Runs `start` once the jobs before it are done; the next waits for it, however it ends. Until
   * then, `signal` ends it as cancelled and {@link ExportRunner.close} as `closed`: at once, and
   * never started (#2850).
   */
  const queued = <T>(
    start: () => Promise<T>,
    signal: AbortSignal | undefined,
    closed: () => T,
  ): Promise<T | { readonly type: "cancelled" }> => {
    if (signal?.aborted === true) return Promise.resolve({ type: "cancelled" });
    pending += 1;
    return new Promise((resolve, reject) => {
      /** Whether its turn is still to come; from here on, it isn't waiting. */
      const leaveQueue = () => {
        signal?.removeEventListener("abort", cancel);
        return waiting.delete(close);
      };
      const end = (outcome: T | { readonly type: "cancelled" }) => {
        leaveQueue();
        pending -= 1;
        resolve(outcome);
      };
      const cancel = () => end({ type: "cancelled" });
      const close = () => end(closed());
      signal?.addEventListener("abort", cancel, { once: true });
      waiting.add(close);
      queue = queue.then(async () => {
        if (!leaveQueue()) return;
        try {
          resolve(await start());
        } catch (error) {
          reject(error);
        } finally {
          pending -= 1;
        }
      });
    });
  };

  return {
    run: (job, options) =>
      queued(
        () => runOne(job, options),
        options.signal,
        () => exportFailed("closed"),
      ),
    publish: (job, options) =>
      queued(
        () => publishOne(job, options),
        options.signal,
        () => publishFailed("closed"),
      ),
    close() {
      for (const end of [...waiting]) end();
      channel.close();
    },
    async whenIdle() {
      // A job queued while waiting extends the queue: wait for that one too.
      while (pending > 0) await queue;
    },
  };
}
