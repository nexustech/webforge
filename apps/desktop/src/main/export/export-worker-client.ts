import type {
  CheckDrawingsJob,
  ExportJob,
  ExportOutcome,
  OutcomeOf,
  PageSizesJob,
  PageSizesOutcome,
  PublishJob,
  PublishOutcome,
  PublishPoint,
} from "../../shared/export-worker-protocol.js";
import { type PublishProgress, publishProgressSchema } from "../../shared/ipc/publish.js";
import { type ExportProgress, exportProgressSchema } from "../../shared/ipc/site.js";
import { createTurns } from "../in-turn.js";
import {
  BUILD_IDLE_MS,
  createWorkerChannel,
  type JobFailure,
  type JobResult,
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

/** An export, or a check of page sizes, the worker gave no outcome for. */
const exportFailed = (detail: JobFailure) =>
  ({ type: "failed", code: "build-failed", detail }) as const;

/**
 * A publish the worker gave no outcome for. Once a web host's files had begun to change, until all of
 * them are there, some of the changes may be live (#3177). Netlify shows none until it has every
 * file, and may then make it live by itself (#3178).
 */
const publishFailed = (
  detail: JobFailure,
  passed: PublishPoint["point"] | undefined,
  reached: PublishProgress["stage"] | undefined,
): PublishOutcome => ({
  type: "failed",
  code: "failed",
  detail,
  ...(passed === "may-go-live" ? { unsure: true } : {}),
  ...(passed === "changing" && reached !== "verifying" ? { partWay: true } : {}),
});

/** What came of checking a site's drawings: them, cancelled, or why the worker gave no answer. */
type DrawingsChecked =
  | OutcomeOf<"check-drawings">
  | { readonly type: "cancelled" }
  | { readonly type: "failed"; readonly detail: JobFailure };

/** Runs exports of the open site in one utility process; see {@link createExportRunner}. */
export type ExportRunner = {
  /** Runs `job` once the exports before it are done, and resolves with its validated outcome. */
  run(job: ExportJob, options: ExportOptions): Promise<ExportOutcome>;
  /**
   * Builds `job`'s site in the same worker to weigh its pages (#2286), once the jobs before it are
   * done: an export after it has its pictures ready.
   */
  pageSizes(job: PageSizesJob, options: ExportOptions): Promise<PageSizesOutcome>;
  /**
   * Publishes `job` in the same worker, once the jobs before it are done (ADR 0018 §1): the build
   * it has cached serves a publish too.
   */
  publish(
    job: PublishJob,
    options: Omit<ExportOptions, "onProgress"> & {
      readonly onProgress?: ((progress: PublishProgress) => void) | undefined;
      /** Told just before the website may change, or go live by itself (#3178). */
      readonly onPoint?: ((point: PublishPoint) => void) | undefined;
    },
  ): Promise<PublishOutcome>;
  /**
   * Checks what the site's own components drew, once the jobs before it are done, in the worker
   * that then builds with it (C5, #2163).
   */
  checkDrawings(
    job: CheckDrawingsJob,
    options: Pick<ExportOptions, "signal">,
  ): Promise<DrawingsChecked>;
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
  const inTurn = createTurns();
  /** How many jobs have been asked for: whether another came while one waited. */
  let asked = 0;
  /** Aborted as the site closes, then a new one: it ends the jobs waiting by then. */
  let open = new AbortController();

  /**
   * Runs `start` once the jobs before it are done, and answers its outcome, or `failed` with why it
   * has none. Until its turn, `signal` ends it as cancelled and {@link ExportRunner.close} as
   * `closed`: at once, and never started (#2850).
   */
  const queued = <O>(
    start: () => Promise<JobResult<O>>,
    signal: AbortSignal | undefined,
    failed: (detail: JobFailure) => O,
  ): Promise<O | { readonly type: "cancelled" }> => {
    asked += 1;
    return inTurn<O | { readonly type: "cancelled" }>(
      async () => {
        const result = await start();
        return result.ok ? result.outcome : failed(result.reason);
      },
      {
        signal: signal === undefined ? open.signal : AbortSignal.any([open.signal, signal]),
        answer: () => (signal?.aborted === true ? { type: "cancelled" } : failed("closed")),
      },
    );
  };

  /** How a job with an export's options runs, and its own stages: the worker sends nothing else. */
  const exporting = ({ readMedia, signal, onProgress }: ExportOptions) => ({
    idleMs,
    signal,
    readMedia,
    onProgress: (progress: unknown) => {
      const own = exportProgressSchema.safeParse(progress);
      if (own.success) onProgress?.(own.data);
    },
  });

  return {
    run: (job, options) =>
      queued<ExportOutcome>(
        () => channel.run(job, exporting(options)),
        options.signal,
        exportFailed,
      ),
    pageSizes: (job, options) =>
      queued<PageSizesOutcome>(
        () => channel.run(job, exporting(options)),
        options.signal,
        exportFailed,
      ),
    publish: (job, { readMedia, signal, onProgress, onPoint }) => {
      let passed: PublishPoint["point"] | undefined;
      let reached: PublishProgress["stage"] | undefined;
      return queued(
        () =>
          channel.run(job, {
            idleMs,
            signal,
            readMedia,
            // A publish's own stages: the worker sends nothing else for a publish.
            onProgress: (progress) => {
              const own = publishProgressSchema.safeParse(progress);
              if (!own.success) return;
              reached = own.data.stage;
              onProgress?.(own.data);
            },
            onPoint: (point) => {
              passed = point.point;
              onPoint?.(point);
            },
          }),
        signal,
        (detail) => publishFailed(detail, passed, reached),
      );
    },
    checkDrawings: (job, { signal }) =>
      queued<DrawingsChecked>(
        () => channel.run(job, { idleMs, signal }),
        signal,
        (detail) => ({ type: "failed", detail }),
      ),
    close() {
      open.abort();
      open = new AbortController();
      channel.close();
    },
    async whenIdle() {
      let seen: number;
      do {
        seen = asked;
        await inTurn(async () => undefined);
        // A job asked for while waiting: wait for that one too.
      } while (seen !== asked);
    },
  };
}
