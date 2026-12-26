import type { Pipeline, PipelineResources, StoredMedia } from "@webforge/pipeline";
import { RUNS_ALL_CODE } from "@webforge/pipeline";
import type { ComponentLibrary } from "@webforge/site-components";
import type { PreviewJob, PreviewOutcome } from "../shared/export-worker-protocol.js";
import type { JobProgress } from "../shared/worker-channel-protocol.js";
import { buildFailureOf } from "./build-failure.js";
import { resourcesFor } from "./build-resources.js";
import { atMostOnceASecond } from "./once-a-second.js";

/** What the preview's builds keep between them: the preview's own pipeline (3.1). */
export type PreviewChannel = {
  /** Its pages, images and stylesheet kept between builds. */
  readonly pipeline: Pipeline;
};

/** What one build reaches outside the worker: the site's stored bytes, and its components. */
export type PreviewReads = {
  /** The bytes the open site stores under a hash, asked of the main process one at a time (R15). */
  readonly readMedia: (hash: string) => Promise<StoredMedia | undefined>;
  /** The components the site is made of, which it's built with (#2158). */
  readonly library: ComponentLibrary;
  /**
   * Told how far the build has come: every step when the job asks (`everyStep`, #2909), as the
   * person is shown them, else at most once a second, only to say that it's moving (#2842).
   */
  readonly onProgress: (progress: JobProgress) => void;
};

/** Whether two files hold the same bytes. */
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let at = 0; at < a.byteLength; at++) if (a[at] !== b[at]) return false;
  return true;
}

/**
 * Builds the open site for the preview server (3.2), keeping its files for the next build: it
 * answers with those that changed since the last and those gone, so an edit sends the main
 * process a page or a stylesheet, not every image again. With nothing from before (a new worker),
 * it answers with every file, `full`.
 */
export function createPreviewBuilds(
  loadResources: () => Promise<PipelineResources>,
  channel: PreviewChannel,
): (job: PreviewJob, reads: PreviewReads) => Promise<PreviewOutcome> {
  let last: ReadonlyMap<string, Uint8Array> | undefined;
  return async (job, reads) => {
    const tell = job.everyStep === true ? reads.onProgress : atMostOnceASecond(reads.onProgress);
    try {
      const resources = await resourcesFor(job, loadResources, reads.readMedia);
      for await (const event of channel.pipeline.build(job.snapshot, reads.library, resources, {
        mode: "preview",
        // What the main process sent: it has left out the code the owner doesn't trust (#649).
        runsCode: RUNS_ALL_CODE,
        pictureOnly: job.pictureOnly,
      })) {
        if (event.stage !== "done") {
          tell(event);
          continue;
        }
        const { files } = event.site;
        const before = last;
        last = files;
        const changed = [...files]
          .filter(([path, data]) => {
            const was = before?.get(path);
            return was === undefined || !sameBytes(was, data);
          })
          .map(([path, data]) => ({ path, data }));
        const removed = before === undefined ? [] : [...before.keys()].filter((p) => !files.has(p));
        return { type: "previewed", full: before === undefined, changed, removed };
      }
      return { type: "preview-failed", detail: "unexpected" };
    } catch (error) {
      return previewFailureOf(error);
    }
  };
}

/** How a preview's build that threw `error` failed, with the page or image it names (#2859). */
function previewFailureOf(error: unknown): PreviewOutcome {
  const failure = buildFailureOf(error);
  if (failure?.type !== "failed") {
    return { type: "preview-failed", detail: failure?.type ?? "unexpected" };
  }
  const { type: _type, detail, code, ...toFix } = failure;
  return {
    type: "preview-failed",
    detail,
    ...(code === "build-failed" ? {} : { problem: { code, ...toFix } }),
  };
}
