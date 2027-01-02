import { toast, UNTIL_CLOSED } from "@webforge/editor-ui";
import { pluralRefusal, t } from "@webforge/i18n";
import {
  DEFAULT_PORTS,
  type KeepsCode,
  type OwnDrawingsByKey,
  type PublishDestination,
  type SiteDoc,
  withKeptCode,
} from "@webforge/model";
import type { Catalogue } from "@webforge/site-components/catalogue-data";
import type { PublishApi, PublishProgress, PublishResult } from "../../shared/ipc/publish.js";
import type { VersionsApi } from "../../shared/ipc/versions.js";
import { callMain } from "../call-main.js";
import {
  buildProgressText,
  countedFromOne,
  gateOnSiteCheck,
  runWithProgress,
} from "../editor/build-flow.js";
import { type ReportLines, reportLines } from "../editor/build-report.js";
import { codeLeftOut } from "../editor/code-left-out.js";
import type { CodeDecision } from "../editor/code-trust.js";
import { namedInFailure, namedNotDrawn } from "../editor/image-file-name.js";
import type { VersionToRepublish } from "../editor/publish-requests.js";
import type { MeasuredSite } from "../editor/window-services.js";

/** What a publish has reached, under the toast's "Publishing…"; counts start from 1. */
export function publishProgressText(progress: PublishProgress): string {
  switch (progress.stage) {
    case "uploading":
      return t("publish.progress.uploading", countedFromOne(progress));
    case "preparing":
    case "finishing":
    case "verifying":
      return t(`publish.progress.${progress.stage}`);
    default:
      return buildProgressText(progress);
  }
}

/** A publish that went live, for *Your site is live*. */
export type LivePublish = Omit<
  Extract<PublishResult, { status: "published" }>,
  "status" | "leftOut" | "sizes"
> & {
  /** The publish's own name, which Open goes by: main opens only where it published. */
  readonly operationId: string;
  /** What the build left out, if anything (#2937), as Export's report lists it. */
  readonly leftOut?: ReportLines;
};

/**
 * Where a publish that stopped for no reason of its own had come to, by the last stage it reached
 * (`undefined` before the first): what that means for the website, and what to do (#1014).
 */
function stageFailure(reached: PublishProgress["stage"] | undefined): string {
  switch (reached) {
    case "preparing":
      return t("publish.failed.stage.connect");
    case "uploading":
      return t("publish.failed.stage.upload");
    case "finishing":
    case "verifying":
      return t("publish.failed.stage.verify");
    default:
      return t("publish.failed.stage.build");
  }
}

type PublishFailed = Extract<PublishResult, { status: "failed" }>;

/**
 * What to tell the person about a publish that failed: what happened, and what to do. One that
 * failed for no reason of its own is told by `reached`, the last stage it reached. `site` is what
 * was published: a saved `version` can't be changed, so what stopped it is put right by restoring
 * it first (#2882).
 */
export function publishFailure(
  result: PublishFailed,
  site: SiteDoc,
  {
    reached,
    version = false,
  }: {
    readonly reached?: PublishProgress["stage"] | undefined;
    readonly version?: boolean;
  } = {},
): string {
  switch (result.reason) {
    case "failed":
    case "unknown":
      // One that only had old files to remove never got to sending, but did change the host (#3177).
      return result.partWay === true && reached !== "uploading"
        ? t("publish.failed.failed")
        : stageFailure(reached);
    case "rules-refused":
      return t("publish.failed.rules-refused", {
        setting: t("publish.fileTransfer.redirectRules"),
      });
    case "not-drawn":
      return version
        ? t("publish.republish.failed.not-drawn", namedNotDrawn(result))
        : t("publish.failed.not-drawn", namedNotDrawn(result));
    case "reserved-name":
    case "unreadable-image":
    case "image-too-tall":
      return version
        ? t(`publish.republish.failed.${result.reason}`, namedInFailure(result, site))
        : t(`publish.failed.${result.reason}`, namedInFailure(result, site));
    default:
      return t(`publish.failed.${result.reason}`);
  }
}

/** What publishing reaches: the open site, the main process's calls and the window's dialogs. */
export type PublishFlow = {
  /** The open site, as it is now. */
  readonly site: () => SiteDoc;
  /** The site's components as data, its own included, with what's known to be left out (#2158, C5). */
  readonly catalogue: () => Catalogue;
  /** Keeps what main had drawn of the site's own components when it refused, for Site Check. */
  readonly drawingsTold: (drawings: OwnDrawingsByKey) => void;
  /** Ends the canvas's edit in progress, so the publish has what the person sees (A4). */
  readonly flushCanvas: () => void;
  /** Asks about the site's code its owner hasn't written here or confirmed (#649). */
  readonly confirmCode: (site: SiteDoc) => Promise<CodeDecision>;
  /** Shows the Site Check panel (3.6), where each *Must fix* has its place and, often, a *Fix*. */
  readonly showSiteCheck: () => void;
  readonly api: Pick<PublishApi, "publish" | "cancel" | "onProgress">;
  /** Reads a saved version's site, to ask about its code before republishing it (4.6b). */
  readonly versions: Pick<VersionsApi, "readSite">;
  /** The opening of the site this window was loaded for (R6). */
  readonly sessionId: () => string;
  /** Whether to replace the site another publish left in the destination's folder (A8). */
  readonly askReplace: (destination: string) => Promise<boolean>;
  /** *Your site is live*, at `destination`. */
  readonly showLive: (live: LivePublish, destination: PublishDestination) => void;
  /** Gives Site Check what a phone downloads for each page of the open site published (#2286). */
  readonly measured: (measured: MeasuredSite) => void;
  /** The site's destinations again, for one whose password must be typed again. */
  readonly showDestinations: () => void;
};

/** What is published: the open site, or saved version `versionId` of it, whose site is `site`. */
type Publishing = {
  readonly site: SiteDoc;
  readonly versionId?: string;
  /** Which of the open site's code goes up with it. */
  readonly keeps?: KeepsCode;
};

/** Publishes as operation `operationId`, telling `onProgress` each stage of it alone (A14). */
async function publishThrough(
  flow: PublishFlow,
  destinationId: string,
  operationId: string,
  options: { readonly replaceOtherSite: boolean; readonly versionId?: string },
  onProgress: (progress: PublishProgress) => void,
): Promise<PublishResult> {
  const stop = flow.api.onProgress((of, progress) => {
    if (of === operationId) onProgress(progress);
  });
  try {
    return await flow.api.publish(flow.sessionId(), destinationId, operationId, options);
  } finally {
    stop();
  }
}

/**
 * Where a publish to `destination` goes: another website once it's edited to go elsewhere. On a host
 * of many sites the user decides which one a folder is in, as main's `destinationFingerprint` has it.
 */
function websiteOf(destination: PublishDestination): string {
  if (destination.kind === "netlify") return destination.siteId ?? "";
  const { protocol, user, host, port, folder } = destination.settings;
  return `${protocol}://${user}@${host.toLowerCase()}:${port ?? DEFAULT_PORTS[protocol]}${folder}`;
}

/** The notice up for each website that a publish which stopped may have changed it. */
const mayHaveChanged = new Map<string, string | number>();

/** What {@link mayHaveChanged} knows `destination`'s website by. */
const placeOf = (destination: PublishDestination) => `${destination.id}.${websiteOf(destination)}`;

/** Closes the notice that a publish to `destination`'s website may have changed it, if it's up. */
function closeMayHaveChanged(destination: PublishDestination): void {
  const notice = mayHaveChanged.get(placeOf(destination));
  if (notice === undefined) return;
  mayHaveChanged.delete(placeOf(destination));
  toast.dismiss(notice);
}

/**
 * Says that a publish to `destination` that stopped may have changed the website (#3144, #3177).
 * It's all the person hears of it, so it stays until they close it or a publish there is live.
 * Said again, it's a new notice, which opens in front of any that came since and stays (#2873).
 */
function sayMayHaveChanged(
  destination: PublishDestination,
  message: string,
  description?: string,
): void {
  closeMayHaveChanged(destination);
  const notice = toast.error(message, { description: description ?? null, ...UNTIL_CLOSED });
  mayHaveChanged.set(placeOf(destination), notice);
}

/**
 * Says what a cancelled publish to `destination` may have left on the website; nothing when it
 * stopped in time. `version`: it was republishing a saved one.
 */
export function sayCancelled(
  destination: PublishDestination,
  { unsure, partWay, canGoBack }: Omit<Extract<PublishResult, { status: "cancelled" }>, "status">,
  { version = false }: { readonly version?: boolean } = {},
): void {
  if (partWay === true) {
    const message = version
      ? t("publish.run.partWay.republish")
      : canGoBack === true
        ? t("publish.run.partWay")
        : t("publish.run.partWay.first");
    sayMayHaveChanged(destination, message);
  } else if (unsure === true) {
    sayMayHaveChanged(
      destination,
      t("publish.run.cancelUnsure", { destination: destination.name }),
    );
  }
}

/**
 * Says why a publish to `destination` failed part-way, and that the website may have changed. A
 * refused `.htaccess` says by itself what the website has and hasn't got by then (#3197).
 */
export function sayFailedPartWay(
  destination: PublishDestination,
  reason: PublishFailed["reason"],
  why: string,
): void {
  const detail = reason === "rules-refused" ? undefined : t("publish.run.partWay.detail");
  sayMayHaveChanged(destination, why, detail);
}

/**
 * Publishes `publishing` to `destination` once it's been checked: its progress in a toast whose
 * Cancel stops it, a folder holding another site asked about before it's replaced (A8), then
 * *Your site is live*, or what went wrong and what to do.
 */
async function publishChecked(
  flow: PublishFlow,
  destination: PublishDestination,
  { site, versionId, keeps = () => true }: Publishing,
): Promise<void> {
  let replaceOtherSite = false;
  for (;;) {
    // The open site as the person sees it; a saved version is in the file already.
    if (versionId === undefined) flow.flushCanvas();
    // What main reads once it's saved: an edit made since is one made after the sizes.
    const published = flow.site();
    // This publish's own name, which its progress, its Cancel and its Open go by (A14).
    const operationId = crypto.randomUUID();
    const options = { replaceOtherSite, ...(versionId === undefined ? {} : { versionId }) };
    // The last stage it reached, which a failure with no reason of its own is told by (#1014).
    let reached: PublishProgress["stage"] | undefined;
    const { result, progress } = await runWithProgress<PublishProgress, PublishResult>({
      working: t("publish.run.working"),
      describe: publishProgressText,
      cancelLabel: t("publish.run.cancel"),
      cancelling: t("publish.run.cancelling"),
      cancel: () => flow.api.cancel(operationId),
      // Live by then: only the check of it is left.
      pastCancel: ({ stage }) => stage === "verifying",
      run: (onProgress) =>
        publishThrough(flow, destination.id, operationId, options, (progress) => {
          reached = progress.stage;
          onProgress(progress);
        }),
      failed: { status: "failed", reason: "unknown" },
      failureKey: "publish",
    });
    // A notice of its own, not the progress's changed in place: it opens in front of any that came
    // since and stays, such as the links a delete left behind (#2873).
    const fail = (message: string) => {
      toast.dismiss(progress);
      toast.error(message);
    };
    switch (result.status) {
      case "published": {
        toast.dismiss(progress);
        // What's live there is known now, whatever a stopped publish before it did.
        closeMayHaveChanged(destination);
        const { status: _published, leftOut, sizes, ...live } = result;
        // The open site's only: a saved version isn't what Site Check is about.
        if (sizes !== undefined && versionId === undefined) {
          const at = new Date().toISOString();
          flow.measured({ sizes, site: published, codeLeftOut: codeLeftOut(published, keeps), at });
        }
        const lines = leftOut === undefined ? {} : { leftOut: reportLines(leftOut, site) };
        flow.showLive({ ...live, ...lines, operationId }, destination);
        return;
      }
      case "cancelled":
        toast.dismiss(progress);
        // Not closed as if nothing had changed, when the website may have (#3144, #3177).
        sayCancelled(destination, result, { version: versionId !== undefined });
        return;
      case "must-fix":
        if (versionId !== undefined) {
          // Site Check shows the open site, not the version: it's restored to be fixed.
          fail(pluralRefusal("publish.republish.mustFix", result.count));
          return;
        }
        // Main's own gate found what this window's didn't: the code it trusts may differ, and it had
        // the site's own components drawn on every page. Site Check lists it with those.
        if (result.drawings !== undefined) flow.drawingsTold(result.drawings);
        fail(pluralRefusal("siteCheck.publishBlocked", result.count));
        flow.showSiteCheck();
        return;
      case "sign-in-needed":
        fail(
          t(
            versionId === undefined
              ? "publish.failed.signInNeeded"
              : "publish.failed.republishSignInNeeded",
          ),
        );
        flow.showDestinations();
        return;
      case "failed":
        if (result.reason === "other-site" && !replaceOtherSite) {
          toast.dismiss(progress);
          if (!(await flow.askReplace(destination.name))) return;
          replaceOtherSite = true;
          continue;
        }
        {
          const why = publishFailure(result, site, { reached, version: versionId !== undefined });
          // A refused .htaccess may come before any file changed, but what it says is as lasting.
          if (result.partWay !== true && result.reason !== "rules-refused") return void fail(why);
          toast.dismiss(progress);
          sayFailedPartWay(destination, result.reason, why);
        }
        return;
    }
  }
}

/**
 * Publishes the open site to `destination` (4.5, F-PB-2). It first asks about code the owner
 * hasn't written here or confirmed (#649); anything Site Check lists as *Must fix* for publishing
 * stops it at once, showing Site Check (X5, ADR 0016). The canvas's edit in progress ends, and
 * main has the window save before it reads the site (A4, ADR 0018 §3); the progress shows in a
 * toast whose Cancel stops it. A folder holding another site asks before it's replaced (A8). Then
 * *Your site is live*, or what went wrong and what to do.
 */
export async function publishTo(flow: PublishFlow, destination: PublishDestination): Promise<void> {
  const site = flow.site();
  // Whether it got as far as publishing: before, nothing was sent (#1014).
  let started = false;
  await callMain(
    async () => {
      const code = await flow.confirmCode(site);
      if (!code.go) return;
      const gate = {
        blocked: (count: number) => pluralRefusal("siteCheck.publishBlocked", count),
        showSiteCheck: flow.showSiteCheck,
        allowListConfirmed: code.allowListConfirmed,
        host: destination.kind === "netlify" ? ("netlify" as const) : undefined,
        catalogue: flow.catalogue(),
      };
      if (!gateOnSiteCheck(withKeptCode(flow.site(), code.keeps), "publish", gate)) return;
      started = true;
      await publishChecked(flow, destination, { site, keeps: code.keeps });
    },
    { context: "publish", failed: () => failedAt(started) },
  );
}

/** Version `versionId`'s site, read from the file; none, said why, when it can't be read. */
async function versionSite(flow: PublishFlow, versionId: string): Promise<SiteDoc | undefined> {
  const read = await flow.versions.readSite(flow.sessionId(), versionId);
  if (read.status === "ok") return read.site;
  toast.error(
    t(
      read.status === "not-found"
        ? "publish.failed.no-version"
        : read.status === "unreadable"
          ? "publish.failed.unreadable-version"
          : "publish.failed.unknown",
    ),
  );
  return undefined;
}

/**
 * Republishes saved version `version` to `destination` (4.6b, F-PB-3, ADR 0018 §3), as
 * {@link publishTo} publishes the open site, which stays as it is. It asks first about the
 * version's code the owner hasn't written here or confirmed (#649). Main reads the version from
 * the file and runs the publish gate on it (§4): a version with anything to fix can't be
 * republished, and says so, since Site Check shows the open site. Once live, main records where it
 * went on the version.
 */
export async function republishTo(
  flow: PublishFlow,
  destination: PublishDestination,
  version: VersionToRepublish,
): Promise<void> {
  let started = false;
  await callMain(
    async () => {
      const site = await versionSite(flow, version.id);
      if (site === undefined) return;
      const code = await flow.confirmCode(site);
      if (!code.go) return;
      started = true;
      await publishChecked(flow, destination, { site, versionId: version.id });
    },
    { context: "publish", failed: () => failedAt(started) },
  );
}

/** What went wrong with a publish, by whether it had `started`: before, nothing was sent (#1014). */
const failedAt = (started: boolean) =>
  t(started ? "publish.failed.unknown" : "publish.failed.start");
