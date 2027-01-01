import type { PipelineResources } from "@webforge/pipeline";
import type { PageSizesJob, PageSizesOutcome } from "../shared/export-worker-protocol.js";
import { buildFailureOf } from "./build-failure.js";
import { resourcesFor } from "./build-resources.js";
import { measured } from "./measured.js";
import type { ExportChannel } from "./run-export.js";

/**
 * Builds the site of `job` as an export does, to weigh its pages (#2286, *Check Page Sizes*), and
 * writes nothing; never throws.
 */
export async function runPageSizes(
  job: PageSizesJob,
  loadResources: () => Promise<PipelineResources>,
  channel: Omit<ExportChannel, "movedOn">,
): Promise<PageSizesOutcome> {
  try {
    const resources = await resourcesFor(job, loadResources, channel.readMedia);
    const events = channel.pipeline.build(job.snapshot, channel.library, resources, {
      mode: "export",
      signal: channel.signal,
    });
    for await (const event of events) {
      if (event.stage !== "done") {
        channel.onProgress?.(event);
        continue;
      }
      const { sizes } = measured(event.site, job.snapshot);
      return sizes === undefined
        ? { type: "failed", code: "build-failed", detail: "not-measured" }
        : { type: "measured", sizes };
    }
  } catch (error) {
    const built = buildFailureOf(error);
    if (built !== undefined) return built;
  }
  return { type: "failed", code: "build-failed", detail: "unexpected" };
}
