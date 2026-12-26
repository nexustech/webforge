import {
  type Pipeline,
  type PipelineResources,
  type StoredMedia,
  WriteError,
  writeSiteFolder,
  writeSiteZip,
} from "@webforge/pipeline";
import type { ComponentLibrary } from "@webforge/site-components";
import type { ExportJob, ExportOutcome } from "../shared/export-worker-protocol.js";
import { type ExportProgress, MAX_REPORTED_WARNINGS } from "../shared/ipc/site.js";
import { buildFailureOf } from "./build-failure.js";
import { resourcesFor } from "./build-resources.js";
import { atMostOnceASecond } from "./once-a-second.js";

/** What an export reaches outside the worker: the site's stored bytes, a cancel, its pipeline. */
export type ExportChannel = {
  /** The bytes the open site stores under a hash, asked of the main process one at a time (R15). */
  readonly readMedia: (hash: string) => Promise<StoredMedia | undefined>;
  /** Aborted when the main process cancels the export. */
  readonly signal: AbortSignal;
  /** The open site's pipeline, which keeps what earlier exports made that this one can use (3.1). */
  readonly pipeline: Pipeline;
  /** The components the site is made of, which it's built with (#2158). */
  readonly library: ComponentLibrary;
  /** Told as the export reaches each stage. */
  readonly onProgress?: ((progress: ExportProgress) => void) | undefined;
};

/** Builds the site of `job` and writes it to its destination; never throws. */
export async function runExport(
  job: ExportJob,
  loadResources: () => Promise<PipelineResources>,
  channel: ExportChannel,
): Promise<ExportOutcome> {
  const started = performance.now();
  try {
    const resources = await resourcesFor(job, loadResources, channel.readMedia);
    const events = channel.pipeline.build(job.snapshot, channel.library, resources, {
      mode: "export",
      signal: channel.signal,
      output: job.output,
    });
    for await (const event of events) {
      if (event.stage !== "done") {
        channel.onProgress?.(event);
        continue;
      }
      const built = event.site;
      // Told again as the files are written, so a large site on a slow drive isn't taken for one
      // that has stopped (#2842).
      const writing = atMostOnceASecond(() => channel.onProgress?.({ stage: "writing" }));
      writing();
      const write = job.format === "zip" ? writeSiteZip : writeSiteFolder;
      await write(built.files, job.destination, channel.signal, writing);
      const { warnings } = built.report;
      return {
        type: "exported",
        pages: built.report.pages,
        files: built.report.files,
        bytes: built.report.bytes,
        // For the report, within the protocol's limits.
        warnings: warnings.slice(0, MAX_REPORTED_WARNINGS).map((warning) => ({
          code: warning.code,
          page: warning.page.slice(0, 1024),
          detail: warning.detail.slice(0, 2048),
          ...(warning.place === undefined ? {} : { place: warning.place }),
        })),
        warningCount: warnings.length,
        durationMs: Math.round(performance.now() - started),
      };
    }
    return { type: "failed", code: "build-failed", detail: "unexpected" };
  } catch (error) {
    const built = buildFailureOf(error);
    if (built !== undefined) return built;
    if (error instanceof WriteError) {
      return error.code === "cancelled"
        ? { type: "cancelled" }
        : { type: "failed", code: error.code, detail: error.code };
    }
    return { type: "failed", code: "build-failed", detail: "unexpected" };
  }
}
