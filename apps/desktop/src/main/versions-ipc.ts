import { fillFromSitePackage } from "@webforge/storage";
import type { IpcMain } from "electron";
import type { PreviewPage } from "../shared/ipc/preview.js";
import type { SiteContent } from "../shared/ipc/site.js";
import type { RequestedVersionReason, SaveVersionResult } from "../shared/ipc/versions.js";
import type { AppFeature } from "./app-feature.js";
import { registerIpcHandler } from "./ipc.js";
import type { OpenQueue } from "./open-queue.js";
import type { ProjectDialogs } from "./project-ipc.js";
import type { ProjectSession } from "./project-session.js";

/** What the `versions` calls are made with: injectable for tests. */
export type VersionsOptions = {
  readonly session: Pick<ProjectSession, "forSession" | "create" | "cleanUp">;
  readonly dialogs: Pick<ProjectDialogs, "chooseNewProjectPath">;
  /**
   * A version's picture (#1561): page `page` of `site`, drawn off screen as the export draws it,
   * the top of it as a JPEG; none when it can't be drawn. Never the editor's canvas, with its
   * outlines, badges and grips (anti-pattern 26).
   */
  readonly pictureOf: (
    sessionId: string,
    site: SiteContent,
    page: PreviewPage,
  ) => Promise<Uint8Array | undefined>;
  /** Tells the window version `id` of opening `sessionId` is saved, which then asks for its picture. */
  readonly saved?: (sessionId: string, id: string) => void;
  /** How many of Webforge's own versions the person keeps (P3). */
  readonly versionsKept: () => Promise<number>;
  /** Runs before another site replaces the open one, as for Open Site (the Recent list's picture). */
  readonly beforeSwitch?: () => Promise<void>;
  /** Main's one switch of site at a time (#1778), which Open as New Site takes its turn in. */
  readonly queue: OpenQueue;
  /**
   * Tells the window the person has chosen where Open as New Site saves the new site, so it says
   * the site is opening only from then (#1745, #1788).
   */
  readonly chosen?: () => void;
  /** Asks the renderer to save its last changes, before a version is saved. */
  readonly flush?: () => Promise<void>;
  /** The time, in milliseconds: `Date.now` unless a test sets it. */
  readonly now?: () => number;
  /**
   * How long each save waits before it starts, in milliseconds: none but in E2E tests, which slow
   * it to see what the person sees meanwhile (#1949, {@link e2eSlowSaveMs}).
   */
  readonly slowSaveMs?: number;
};

/** The variable E2E tests launch the app with to slow each version's save, in milliseconds. */
const E2E_SLOW_SAVE_VARIABLE = "WEBFORGE_E2E_SLOW_VERSION_SAVE";

/**
 * How long each version's save waits first: what `WEBFORGE_E2E_SLOW_VERSION_SAVE` says, up to 10
 * s, in an unpackaged app as the E2E tests launch it (#1949); never in the installed app.
 */
export function e2eSlowSaveMs(packaged: boolean, env: NodeJS.ProcessEnv = process.env): number {
  if (packaged) return 0;
  const ms = Number(env[E2E_SLOW_SAVE_VARIABLE]);
  return Number.isFinite(ms) && ms > 0 ? Math.min(ms, 10_000) : 0;
}

/**
 * The least time between two versions before a change to every page in one opening (4.6): the
 * first of a burst of changes (deleting ten pages, trying five themes) holds the site from before
 * them, and a burst can't push the daily versions out of Versions kept. AI apps' versions (4.9,
 * S20) are among them.
 */
export const BEFORE_SITE_WIDE_GAP_MS = 5 * 60_000;

/** What main's own callers save versions with. */
export type Versions = {
  /**
   * Saves an automatic version before a change that isn't the person's own edit, with its last
   * changes saved first: the security review's S20 version before an AI app's first change in a
   * connection ("Before ‹app›'s changes", 4.9). The same path as the renderer's before-site-wide
   * version, so it keeps Versions kept too.
   */
  saveVersionBefore(sessionId: string, name: string): Promise<SaveVersionResult>;
};

/**
 * Registers the `versions` IPC calls (F-SITE-4, 4.6): each on the opening of the site the renderer
 * was loaded for (R6), never on one a hand-off opened since.
 */
export function registerVersionsHandlers(
  ipc: Pick<IpcMain, "handle">,
  isTrustedSender: (senderUrl: string) => boolean,
  options: VersionsOptions,
): Versions {
  const { session, dialogs, pictureOf, versionsKept, beforeSwitch, flush } = options;
  const { queue } = options;
  const now = options.now ?? Date.now;
  const slowSaveMs = options.slowSaveMs ?? 0;
  /** When each opening's last version before a change to every page was saved. */
  const lastBeforeSiteWide = new Map<string, number>();
  /**
   * Saves the site's file as it is as a version of the opening `sessionId`. Its picture comes
   * after (#1561): drawing it takes a build, which the save doesn't wait for.
   */
  const save = async (
    sessionId: string,
    name: string,
    reason: RequestedVersionReason,
  ): Promise<SaveVersionResult> => {
    const site = session.forSession(sessionId);
    const stale = site.staleReason();
    if (stale !== undefined) return { status: "failed", reason: stale };
    const throttled = reason === "before-site-wide";
    if (throttled) {
      const last = lastBeforeSiteWide.get(sessionId);
      if (last !== undefined && now() - last < BEFORE_SITE_WIDE_GAP_MS)
        return { status: "skipped" };
      // Taken now, so a second request while this one saves is skipped too.
      lastBeforeSiteWide.set(sessionId, now());
    }
    if (slowSaveMs > 0) await new Promise((resolve) => setTimeout(resolve, slowSaveMs));
    // The site as the person sees it: autosave's last changes saved first (ADR 0018 §3).
    await flush?.();
    const saved = await site.saveVersion({ name, reason, kept: await versionsKept() });
    if (saved.status === "saved") options.saved?.(sessionId, saved.version.id);
    // One that wasn't saved doesn't count: the next change tries again.
    if (throttled && saved.status !== "saved") lastBeforeSiteWide.delete(sessionId);
    return saved;
  };
  registerIpcHandler(ipc, "listVersions", isTrustedSender, (sessionId) =>
    session.forSession(sessionId).listVersions(),
  );
  registerIpcHandler(ipc, "saveVersion", isTrustedSender, (sessionId, { name, reason }) =>
    save(sessionId, name, reason),
  );
  registerIpcHandler(ipc, "updateVersion", isTrustedSender, (sessionId, id, update) =>
    session.forSession(sessionId).updateVersion(id, update),
  );
  registerIpcHandler(ipc, "deleteVersion", isTrustedSender, (sessionId, id) =>
    session.forSession(sessionId).deleteVersion(id),
  );
  // Clean up (P3): the last changes saved first, then collection and a VACUUM while saves wait.
  registerIpcHandler(ipc, "cleanUpVersions", isTrustedSender, async (sessionId) => {
    const stale = session.forSession(sessionId).staleReason();
    if (stale !== undefined) return { status: "failed", reason: stale };
    await flush?.();
    return session.cleanUp(sessionId);
  });
  // A version's picture (#1561), from its site as the renderer gives it: drawn, then added.
  registerIpcHandler(
    ipc,
    "addVersionPicture",
    isTrustedSender,
    async (sessionId, id, content, page) => {
      const site = session.forSession(sessionId);
      const stale = site.staleReason();
      if (stale !== undefined) return { status: "failed", reason: stale };
      const picture = await pictureOf(sessionId, content, page);
      if (picture === undefined) return { status: "failed", reason: "draw" };
      return site.addVersionPicture(id, picture);
    },
  );
  registerIpcHandler(ipc, "readVersionSite", isTrustedSender, (sessionId, id) =>
    session.forSession(sessionId).readVersionSite(id),
  );
  // Open version as new site (P5): the version read first, then a new site where the person
  // chooses, with its pages, Media and choices but no destinations (ADR 0018 §2).
  registerIpcHandler(ipc, "openVersionAsNewSite", isTrustedSender, async (sessionId, id, name) => {
    const site = session.forSession(sessionId);
    const stale = site.staleReason();
    if (stale === "stale-session") return { status: "canceled" };
    const read = await site.versionPackage(id);
    if (!("pack" in read)) {
      return read.status === "failed" && read.reason === "stale-session"
        ? { status: "canceled" }
        : { status: "failed", reason: read.status === "not-found" ? "not-found" : "corrupt" };
    }
    const path = await dialogs.chooseNewProjectPath(name);
    if (path === undefined) return { status: "canceled" };
    options.chosen?.();
    return queue.run(
      async () => {
        await beforeSwitch?.();
        return session.create(path, {
          name,
          fill: async ({ store }) => fillFromSitePackage(store, read.pack),
        });
      },
      () => ({ status: "canceled" as const }),
    );
  });
  return {
    saveVersionBefore: (sessionId, name) => save(sessionId, name, "before-site-wide"),
  };
}

/**
 * Version History as one of the app's features (4.6, #985): its calls, registered once Electron is
 * ready, and the versions main saves itself, before AI apps' and the assistant's changes. One asked
 * for before then fails, as with no site open.
 */
export function versionsFeature(options: VersionsOptions): AppFeature & Versions {
  let versions: Versions | undefined;
  return {
    register(ipc, isTrustedSender) {
      versions = registerVersionsHandlers(ipc, isTrustedSender, options);
    },
    saveVersionBefore: async (sessionId, name) =>
      versions === undefined
        ? { status: "failed", reason: "unknown" }
        : versions.saveVersionBefore(sessionId, name),
  };
}
