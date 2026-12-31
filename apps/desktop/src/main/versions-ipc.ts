import type { PreviewPage } from "../shared/ipc/preview.js";
import type { SiteContent } from "../shared/ipc/site.js";
import type { RequestedVersionReason, SaveVersionResult } from "../shared/ipc/versions.js";
import { versionsChannels } from "../shared/ipc/versions.js";
import type { ProjectResult } from "../shared/ipc-contract.js";
import type { AppFeature } from "./app-feature.js";
import { e2eValue } from "./e2e-hooks.js";
import { type RequestFlush, saveFirst } from "./flush-on-close.js";
import { registerDomain } from "./ipc.js";
import type { OpenQueue } from "./open-queue.js";
import type { ProjectDialogs } from "./project-ipc.js";
import type { ProjectSession } from "./project-session.js";
import type { SiteReaders } from "./site/site-readers.js";
import type { LeaveAnswer } from "./site/site-switch.js";
import { staleFailure, withSite } from "./with-site.js";

/** What the `versions` calls are made with: injectable for tests. */
export type VersionsOptions = {
  readonly session: Pick<ProjectSession, "staleReason" | "forSession" | "create" | "cleanUp">;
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
  /**
   * Tells the window version `id` of opening `sessionId` is saved, which then asks for its picture.
   */
  readonly saved: (sessionId: string, id: string) => void;
  /** How many of Webforge's own versions the person keeps (P3). */
  readonly versionsKept: () => Promise<number>;
  /**
   * Runs before another site replaces the open one, as for Open Site (the Recent list's picture).
   */
  readonly beforeSwitch: () => Promise<LeaveAnswer>;
  /** Saves the open site again once the new site's file is made: see `ProjectDeps`. */
  readonly saveAgain: (left: LeaveAnswer) => Promise<LeaveAnswer>;
  /** Reads the version, and builds the new site from it, in a thread of its own (#2751). */
  readonly readers: Pick<SiteReaders, "withReader">;
  /** Main's one switch of site at a time (#1778), which Open as New Site takes its turn in. */
  readonly queue: OpenQueue;
  /**
   * Tells the window the site is opening: while Open as New Site reads the version (#2751), and
   * again once the person has chosen where to save the new site (#1745, #1788).
   */
  readonly chosen: () => void;
  /** Tells the window the person is being asked where to save it, so its notice hides (#1788). */
  readonly asking: () => void;
  /**
   * Opens the new site for the page that asked, so its answer isn't lost when another site replaces
   * that page while the Save dialog is up (#3162).
   */
  readonly forPage: (work: () => Promise<ProjectResult>) => Promise<ProjectResult>;
  /** Asks the renderer to save its last changes, before a version is saved. */
  readonly flush: RequestFlush;
  /** The time, in milliseconds: `Date.now` unless a test sets it. */
  readonly now?: () => number;
  /**
   * How long each save waits before it starts, in milliseconds: none but in E2E tests, which slow
   * it to see what the person sees meanwhile (#1949, {@link e2eSlowSaveMs}).
   */
  readonly slowSaveMs: number;
};

/**
 * How long each version's save waits first: what `WEBFORGE_E2E_SLOW_VERSION_SAVE` says, up to 10
 * s, in an unpackaged app as the E2E tests launch it (#1949); never in the installed app.
 */
export function e2eSlowSaveMs(packaged: boolean, env: NodeJS.ProcessEnv = process.env): number {
  const ms = Number(e2eValue("slowVersionSave", packaged, env));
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
 * Version History as one of the app's features (F-SITE-4, 4.6, #985, #2003): its calls, each on
 * the opening of the site the renderer was loaded for (R6), never on one a hand-off opened since,
 * registered once Electron is ready; and the versions main saves itself, before AI apps' and the
 * assistant's changes. One asked for before then fails, as with no site open.
 */
export function versionsFeature(options: VersionsOptions): AppFeature & Versions {
  let versions: Versions | undefined;
  return {
    register(ipc, isTrustedSender) {
      const { session, dialogs, pictureOf, versionsKept, beforeSwitch, flush } = options;
      const { queue } = options;
      const now = options.now ?? Date.now;
      const { slowSaveMs } = options;
      /** When each opening's last version before a change to every page was saved. */
      const lastBeforeSiteWide = new Map<string, number>();
      /**
       * Saves the site's file as it is as a version of the opening `sessionId`. Its picture comes
       * after (#1561): drawing it takes a build, which the save doesn't wait for.
       */
      const save = withSite(
        session,
        async (
          sessionId: string,
          name: string,
          reason: RequestedVersionReason,
        ): Promise<SaveVersionResult> => {
          const throttled = reason === "before-site-wide";
          const stamp = now();
          if (throttled) {
            const last = lastBeforeSiteWide.get(sessionId);
            if (last !== undefined && stamp - last < BEFORE_SITE_WIDE_GAP_MS)
              return { status: "skipped" };
            // Taken now, so a second request while this one saves is skipped too.
            lastBeforeSiteWide.set(sessionId, stamp);
          }
          let saved: SaveVersionResult | undefined;
          try {
            if (slowSaveMs > 0) await new Promise((resolve) => setTimeout(resolve, slowSaveMs));
            // The site as the person sees it: autosave's last changes saved first (ADR 0018 §3).
            // Without them a version would miss what the person sees, so none is saved (#3018).
            const unsaved = await saveFirst(flush);
            if (unsaved !== undefined) return { status: "failed", reason: unsaved };
            saved = await session
              .forSession(sessionId)
              .saveVersion({ name, reason, kept: await versionsKept() });
            if (saved.status === "saved") options.saved(sessionId, saved.version.id);
            return saved;
          } finally {
            // One that wasn't saved, or whose save threw, doesn't count: the next change tries
            // again (#2737). Only its own: one taken since, after the gap, is that one's.
            if (
              throttled &&
              saved?.status !== "saved" &&
              lastBeforeSiteWide.get(sessionId) === stamp
            )
              lastBeforeSiteWide.delete(sessionId);
          }
        },
        // A promise either way: saveVersionBefore's callers await it.
        async (reason) => staleFailure(reason),
      );
      registerDomain(ipc, isTrustedSender, versionsChannels, {
        list: (sessionId) => session.forSession(sessionId).listVersions(),
        save: (sessionId, { name, reason }) => save(sessionId, name, reason),
        update: (sessionId, id, update) => session.forSession(sessionId).updateVersion(id, update),
        delete: (sessionId, id) => session.forSession(sessionId).deleteVersion(id),
        // Clean up (P3): the last changes saved first, then collection and a VACUUM while saves
        // wait.
        cleanUp: withSite(
          session,
          async (sessionId) => {
            const unsaved = await saveFirst(flush);
            if (unsaved !== undefined) return { status: "failed", reason: unsaved };
            return session.cleanUp(sessionId);
          },
          staleFailure,
        ),
        // A version's picture (#1561), from its site as the renderer gives it: drawn, then added.
        addPicture: withSite(
          session,
          async (sessionId, id, content, page) => {
            const picture = await pictureOf(sessionId, content, page);
            if (picture === undefined) return { status: "failed", reason: "draw" };
            // Stored only if the site is still open once it's drawn (R6).
            return session.forSession(sessionId).addVersionPicture(id, picture);
          },
          staleFailure,
        ),
        readSite: (sessionId, id) => session.forSession(sessionId).readVersionSite(id),
        // Open version as new site (P5): the version read first, then a new site where the person
        // chooses, with its pages, Media and choices but no destinations (ADR 0018 §2).
        openAsNewSite: (sessionId, id, name) =>
          options.forPage(async () => {
            // No site open answers as the version not read, below.
            if (session.staleReason(sessionId) === "stale-session") return { status: "canceled" };
            return options.readers.withReader(async (reader) => {
              // A large site's version takes a while: the window says so, and stays usable.
              options.chosen();
              const version = await session.forSession(sessionId).readVersionToOpen(id, reader);
              if (version.status !== "read") return version;
              options.asking();
              const path = await dialogs.chooseNewProjectPath(name);
              if (path === undefined) return { status: "canceled" };
              options.chosen();
              return queue.run<ProjectResult>(
                async () => {
                  const left = await beforeSwitch();
                  if (left === "stay") return { status: "canceled" };
                  return session.create(path, {
                    name,
                    build: (_writer, at) => version.build(at, name),
                    beforeOpen: () => options.saveAgain(left),
                  });
                },
                () => ({ status: "canceled" }),
              );
            });
          }),
      });
      versions = {
        saveVersionBefore: (sessionId, name) => save(sessionId, name, "before-site-wide"),
      };
    },
    saveVersionBefore: async (sessionId, name) =>
      versions === undefined
        ? { status: "failed", reason: "unknown" }
        : versions.saveVersionBefore(sessionId, name),
  };
}
