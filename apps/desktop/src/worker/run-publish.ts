import type { BuildWarning, Pipeline, PipelineResources, StoredMedia } from "@webforge/pipeline";
import { isLeftOutWarning, runsTrustedCode } from "@webforge/pipeline/light";
import {
  type BuildOutput,
  PublishError,
  type PublishedEvent,
  type PublishRunEvent,
  publisherFor,
} from "@webforge/publish";
import { type ComponentLibrary, siteSnapshotFor } from "@webforge/site-components";
import type { PublishJob, PublishOutcome, PublishPoint } from "../shared/export-worker-protocol.js";
import type { PublishProgress } from "../shared/ipc/publish.js";
import { buildFailureOf } from "./build-failure.js";
import { resourcesFor } from "./build-resources.js";
import { measured } from "./measured.js";
import { refusedPaths } from "./refused-paths.js";
import { reportedWarnings } from "./reported-warnings.js";

/** What a publish reaches outside the worker: the site's stored bytes, a cancel, its pipeline. */
export type PublishChannel = {
  /** The bytes the site stores under a hash, asked of the main process one at a time (R15). */
  readonly readMedia: (hash: string) => Promise<StoredMedia | undefined>;
  /** Aborted when the main process cancels the publish. */
  readonly signal: AbortSignal;
  /** The worker's pipeline, which keeps what earlier builds made that this one can use (3.1). */
  readonly pipeline: Pipeline;
  /** The components the site is made of: where its images and links are. */
  readonly library: ComponentLibrary;
  /** Told as the publish reaches each stage. */
  readonly onProgress?: ((progress: PublishProgress) => void) | undefined;
  /** Told as it gets further between those stages: one large file going up, say (#2850). */
  readonly movedOn?: (() => void) | undefined;
  /** Told just before the website may change, or go live by itself, for main to keep (#3178). */
  readonly onPoint?: ((point: PublishPoint) => void) | undefined;
  /** The publisher for the job's destination; `publisherFor`'s, unless a test gives its own. */
  readonly publisherFor?: typeof publisherFor | undefined;
};

/**
 * Publishes `job` (4.5, ADR 0018 §1): makes its site's snapshot (§3), builds it for publishing,
 * the code its owner doesn't trust left blank (#649), then sends what changed to the destination
 * and checks the live site (`publishSite`). A republish to Netlify of a deploy it still keeps
 * (`job.restore`, #70) makes that deploy live again instead, nothing built or sent. Never throws,
 * and never puts the sign-in in what it answers or logs.
 */
export async function runPublish(
  job: PublishJob,
  loadResources: () => Promise<PipelineResources>,
  channel: PublishChannel,
): Promise<PublishOutcome> {
  const started = performance.now();
  const progress = (stage: PublishProgress) => channel.onProgress?.(stage);
  try {
    // Made only once there's something to send: a cancelled build signs in nowhere.
    const publisherOf = () =>
      (channel.publisherFor ?? publisherFor)(
        job.destination,
        job.signIn,
        job.trust,
        job.netlifyApi === undefined ? {} : { netlifyApi: job.netlifyApi },
      );
    // A deploy Netlify still keeps goes live again as it was: nothing to build (#70).
    const restorer = job.restore === undefined ? undefined : publisherOf().restore;
    if (job.restore !== undefined && restorer !== undefined) {
      progress({ stage: "preparing" });
      const deploy = job.restore;
      const restoring = await restorer(deploy, channel.signal, () =>
        channel.onPoint?.({ point: "may-go-live", deploy }),
      );
      if (restoring !== undefined) return await outcomeOf(restoring, channel, started);
    }
    // Never built without them: each of its own sections would be left out, and nothing said.
    if (job.drawings === undefined && Object.keys(job.site.components).length > 0) {
      return { type: "drawings-needed" };
    }
    const resources = await resourcesFor(job, loadResources, channel.readMedia);
    let built: BuildOutput | undefined;
    let leftOut: readonly BuildWarning[] = [];
    let sizes: ReturnType<typeof measured> = {};
    const snapshot = siteSnapshotFor(job.site, channel.library);
    const build = channel.pipeline.build(snapshot, channel.library, resources, {
      mode: "publish",
      signal: channel.signal,
      runsCode: runsTrustedCode(job.trustedCode),
      // Netlify Forms send only from a site Netlify serves (4.2).
      host: job.destination.kind === "netlify" ? "netlify" : undefined,
    });
    for await (const event of build) {
      // The files, and the rules for old addresses an Apache host may take (5.15).
      if (event.stage === "done") {
        const { files, htaccess, report } = event.site;
        // Of all it warns of, what isn't on the website: Site Check has listed the rest (#2937).
        leftOut = report.warnings.filter(isLeftOutWarning);
        sizes = measured(event.site, snapshot);
        built = { files, ...(htaccess === undefined ? {} : { htaccess }) };
      } else progress(event);
    }
    if (built === undefined) return { type: "failed", code: "build-failed", detail: "unexpected" };

    const target = {
      site: job.target.site,
      ...(job.target.replaceOtherSite === true ? { replaceOtherSite: true } : {}),
    };
    const run = publisherOf().publish(built, target, channel.signal, {
      movedOn: channel.movedOn,
    });
    const outcome = await outcomeOf(run, channel, started);
    return outcome.type === "published"
      ? {
          ...outcome,
          ...(leftOut.length === 0 ? {} : { leftOut: reportedWarnings(leftOut) }),
          ...sizes,
        }
      : outcome;
  } catch (error) {
    return failureOf(error);
  }
}

/** What a publish run went to, its stages and points told as it goes. */
async function outcomeOf(
  run: AsyncIterable<PublishRunEvent>,
  { onProgress, onPoint }: Pick<PublishChannel, "onProgress" | "onPoint">,
  started: number,
): Promise<PublishOutcome> {
  const progress = (stage: PublishProgress) => onProgress?.(stage);
  let published: PublishedEvent | undefined;
  let check: Extract<PublishOutcome, { type: "published" }>["check"] = "unchecked";
  for await (const event of run) {
    if (event.type === "preparing") progress({ stage: "preparing" });
    else if (event.type === "uploading") {
      progress({ stage: "uploading", done: event.done, total: event.total });
    } else if (event.type === "changing") onPoint?.({ point: "changing" });
    else if (event.type === "mayGoLive") {
      onPoint?.({ point: "may-go-live", deploy: event.version });
    } else if (event.type === "finishing") progress({ stage: "finishing" });
    else if (event.type === "published") published = event;
    else if (event.type === "verifying") progress({ stage: "verifying" });
    else check = event.result.status;
  }
  if (published === undefined) {
    return { type: "failed", code: "failed", detail: "unexpected" };
  }
  return {
    type: "published",
    url: published.url,
    uploaded: published.uploaded,
    unchanged: published.unchanged,
    removed: published.removed,
    ...(published.refused === undefined ? {} : { refused: refusedPaths(published.refused) }),
    ...(published.rulesPutBack === true ? { rulesPutBack: true } : {}),
    ...(published.nothingChanged === true ? { nothingChanged: true } : {}),
    ...(published.version === undefined ? {} : { version: published.version }),
    ...(published.restored === true ? { restored: true } : {}),
    check,
    durationMs: Math.round(performance.now() - started),
  };
}

/** What became of a publish that threw: by its code only, never with a secret or a path. */
function failureOf(error: unknown): PublishOutcome {
  if (error instanceof PublishError) {
    const { code } = error;
    const left = {
      ...(error.unsure ? { unsure: true as const } : {}),
      ...(error.partWay ? { partWay: true as const } : {}),
    };
    const copy = error.oldCopy ? { oldCopy: true as const } : {};
    if (code !== "cancelled") return { type: "failed", code, detail: code, ...left, ...copy };
    return { type: "cancelled", ...left };
  }
  return buildFailureOf(error) ?? { type: "failed", code: "failed", detail: "unexpected" };
}
