import type { PublishDestination, VersionPublish } from "@webforge/model";
import type { VersionManifest } from "@webforge/storage";
import type { PublishPoint } from "../../shared/export-worker-protocol.js";
import { logFailure } from "../log.js";
import type { SessionSite } from "../session-site.js";
import type { SiteStore } from "../site/site-store.js";
import { confirmPublished, withdrawVersion } from "./publish-record.js";
import type { PublishStage } from "./publish-stage.js";
import {
  type UnsettledKey,
  type UnsettledPublish,
  type UnsettledPublishes,
  unsettledKey,
  webHostKey,
} from "./unsettled-publishes.js";

/** What following a publish needs. */
export type PublishTrackingDeps = {
  readonly site: Pick<SiteStore, "withStore"> & Pick<SessionSite, "staleReason" | "saveVersion">;
  readonly unsettled: Pick<UnsettledPublishes, "add" | "drop">;
  readonly stage: PublishStage;
  /** The keys of the publishes still running, which aren't asked about. */
  readonly running: Set<UnsettledKey>;
  readonly versionsKept: () => number;
  readonly now: () => Date;
  /** Cancelled: closing asks nothing about it from then on, as the person has said to stop. */
  readonly signal: AbortSignal;
};

/** The publish followed. */
type Followed = {
  readonly projectId: string;
  readonly destination: PublishDestination;
  /** What it sends, for the version it saves. */
  readonly manifest: VersionManifest;
  /** The version it republishes, if it does. */
  readonly versionId: string | undefined;
  /** That version's deploy, if Netlify is asked to make it live again. */
  readonly restore: string | undefined;
  /** Whether a version has been published to this destination before. */
  readonly earlier: boolean;
};

/**
 * Follows one publish from just before its website may change (#3178, #3233): writes it down, so the
 * next opening can say what became of it if nobody hears, and says whether closing should ask first.
 *
 * To Netlify, which may finish by itself, it also saves the version then, as nothing else holds what
 * was sent once the site has closed. A web host's is only written down. Nothing here stops a publish:
 * what can't be written is logged.
 */
export type FollowedPublish = ReturnType<typeof followPublish>;

/** See {@link FollowedPublish}. */
export function followPublish(deps: PublishTrackingDeps, publish: Followed) {
  const { site, unsettled, running } = deps;
  const { projectId, destination, manifest, versionId } = publish;
  const at = { projectId, destinationId: destination.id };
  const hostKey = webHostKey(projectId, destination.id);
  const toNetlify = destination.kind === "netlify";
  /** Ends the stage at which closing asks. */
  let over: (() => void) | undefined;
  /** What was written down, and the version saved with it. */
  let record: UnsettledPublish | undefined;
  let saved: string | undefined;
  /** The writes, one after another: an ending waits for them. */
  let writes: Promise<void> = Promise.resolve();
  const inTurn = (work: () => Promise<void>) => {
    writes = writes.then(work).catch((error: unknown) => {
      logFailure("Webforge could not write down a publish", error);
    });
  };
  if (!toNetlify) running.add(hostKey);

  const stageOver = () => {
    over?.();
    over = undefined;
  };
  deps.signal.addEventListener("abort", stageOver, { once: true });

  /** Saves what is being sent, deleting no older version: one that isn't live pushes none out. */
  const saveEarly = async () => {
    const result = await site.saveVersion({ name: "", reason: "on-publish", documents: manifest });
    if (result.status === "saved") saved = result.version.id;
  };

  const writeDown = async (next: UnsettledPublish) => {
    record = next;
    running.add(unsettledKey(next));
    await unsettled.add(next);
  };

  const drop = async () => {
    if (record !== undefined) await unsettled.drop(unsettledKey(record));
  };

  return {
    /** The publish is about to pass `point`. */
    passed(point: PublishPoint): void {
      const sentAt = deps.now().toISOString();
      if (!deps.signal.aborted) {
        stageOver();
        over = deps.stage.begin(toNetlify ? "netlify" : "web-host");
      }
      if (point.point === "changing") {
        inTurn(() =>
          writeDown({
            to: "web-host",
            ...at,
            sentAt,
            ...(versionId === undefined ? {} : { republished: true }),
            ...(publish.earlier ? { earlier: true } : {}),
          }),
        );
        return;
      }
      const siteId = destination.kind === "netlify" ? destination.siteId : undefined;
      if (siteId === undefined) return;
      const { deploy: deployId } = point;
      inTurn(async () => {
        if (versionId === undefined) await saveEarly();
        const version = versionId ?? saved;
        await writeDown({
          to: "netlify",
          ...at,
          sentAt,
          siteId,
          deployId,
          how:
            versionId === undefined
              ? "publish"
              : deployId === publish.restore
                ? "restore"
                : "republish",
          ...(version === undefined ? {} : { versionId: version }),
        });
      });
    },

    /** Everything is there, and the live site is being checked. */
    everythingSent(): void {
      stageOver();
      // Whatever an earlier publish left half done there is put right too, if nothing was sent now.
      if (!toNetlify) inTurn(() => unsettled.drop(hostKey));
    },

    /**
     * It's live: records where the version went, and gives whether it did. That's the one saved as it
     * was sent, or the one republished, or else one saved now.
     */
    async live(publishedTo: VersionPublish): Promise<boolean> {
      stageOver();
      if (!toNetlify) inTurn(() => unsettled.drop(hostKey));
      await writes;
      const kept = deps.versionsKept();
      const recorded =
        versionId !== undefined
          ? await confirmPublished(site, versionId, publishedTo)
          : (saved !== undefined && (await confirmPublished(site, saved, publishedTo, kept))) ||
            (
              await site.saveVersion({
                name: "",
                reason: "on-publish",
                kept,
                documents: manifest,
                publishedTo,
              })
            ).status === "saved";
      // One whose version couldn't be told stays, for the next opening to tell it.
      if (toNetlify && site.staleReason() === undefined && (recorded || saved === undefined)) {
        await drop();
      }
      return recorded;
    },

    /** It stopped: `unsure` when Netlify may make it live all the same. */
    async stopped(unsure: boolean): Promise<void> {
      stageOver();
      await writes;
      // Nobody was told of one whose site has closed, and its version is out of reach.
      if (unsure || record === undefined || site.staleReason() !== undefined) return;
      if (saved !== undefined && !(await withdrawVersion(site, saved))) return;
      await drop();
    },

    /** Resolves once all it has to write so far is written. */
    written: () => writes,

    /** It has ended, however it did: resolves once all it writes is written. */
    async ended(): Promise<void> {
      stageOver();
      deps.signal.removeEventListener("abort", stageOver);
      await writes;
      running.delete(hostKey);
      if (record !== undefined) running.delete(unsettledKey(record));
    },
  };
}
