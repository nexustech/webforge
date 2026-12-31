import { readFile, stat } from "node:fs/promises";
import { basename } from "node:path";
import { errnoOf } from "@webforge/errors";
import { t } from "@webforge/i18n/main";
import { safeFileName } from "@webforge/model";
import {
  fillFromSiteZip,
  readSiteZip,
  SITE_ZIP_MAX_BYTES,
  type SiteZip,
  SiteZipError,
  writeInPlace,
} from "@webforge/storage";
import type { NewSiteRequest, ProjectResult, ReadSiteResult } from "../shared/ipc/project.js";
import { projectChannels } from "../shared/ipc/project.js";
import type { ProjectFailureReason } from "../shared/ipc-contract.js";
import type { CallsFeature } from "./app-feature.js";
import type { Backups } from "./backups.js";
import { copyContents } from "./copy-contents.js";
import { type RequestFlush, saveFirst } from "./flush-on-close.js";
import { releasesThatOpen } from "./format-releases.js";
import { registerDomain } from "./ipc.js";
import { logFailure } from "./log.js";
import { makeNewSite, newSiteLanguage, type TemplateReader } from "./new-site.js";
import type { OpenQueue } from "./open-queue.js";
import type { ProjectSession } from "./project-session.js";
import type { RecentSites } from "./recent-sites.js";
import { openOrRecover, type RecoveryDialogs } from "./recovery.js";
import { samePath } from "./site/site-paths.js";
import type { LeaveAnswer } from "./site/site-switch.js";
import { recordUsage, type UsageEvent } from "./usage/usage.js";
import { staleCanceled, staleFailure, withSite } from "./with-site.js";

/** Native file dialogs, injected so the handlers can be tested without Electron. */
export type ProjectDialogs = {
  /**
   * Asks where to save a new site, offering a file named after it (`safeFileName`); `undefined` if
   * the user cancels.
   */
  chooseNewProjectPath(siteName: string): Promise<string | undefined>;
  /** Asks which site to open; `undefined` if the user cancels. */
  chooseProjectToOpen(): Promise<string | undefined>;
  /**
   * Asks where to save a copy of the site called `siteName` as a ZIP (4.7), offering a file named
   * after it; `undefined` if the user cancels.
   */
  chooseSiteZipToSave(siteName: string): Promise<string | undefined>;
  /** Asks which site's ZIP to open (4.7); `undefined` if the user cancels. */
  chooseSiteZipToOpen(): Promise<string | undefined>;
  /**
   * Asks where to save the copy from before an update as a site file of its own, offering
   * `fileName` (#1525); `undefined` if the user cancels.
   */
  chooseKeptCopyToSave(fileName: string): Promise<string | undefined>;
};

/** Why a site's ZIP can't be opened, as the open dialog's failure says it. */
const SITE_ZIP_FAILURES = {
  "not-a-site-zip": "not-a-project",
  damaged: "corrupt",
  "newer-format": "newer-format",
  "older-format": "older-format",
  "too-large": "too-large",
} as const satisfies Record<SiteZipError["code"], ProjectFailureReason>;

/** The site in the ZIP at `path`, read and checked, or why it can't be opened. */
async function readSiteZipFile(
  path: string,
): Promise<SiteZip | { readonly reason: ProjectFailureReason }> {
  try {
    const { size } = await stat(path);
    if (size > SITE_ZIP_MAX_BYTES) return { reason: "too-large" };
    return readSiteZip(await readFile(path));
  } catch (error) {
    if (error instanceof SiteZipError) return { reason: SITE_ZIP_FAILURES[error.code] };
    if (errnoOf(error) === "ENOENT") return { reason: "not-found" };
    logFailure("Webforge could not read a site's ZIP", error);
    return { reason: "unknown" };
  }
}

/**
 * How a new site was made, for the usage summary (5.40): from an AI app's brief, empty, the quick
 * start's (its answers came with it), or a template's as it is; by the template's id, never
 * anything typed.
 */
function siteStarted(request: NewSiteRequest): UsageEvent {
  // An AI app's brief is counted as one, whatever it chose; once, here, as the site is made.
  if (request.fromBrief === true) {
    return {
      kind: "siteStarted",
      how: "brief",
      ...(request.template === undefined ? {} : { template: request.template }),
    };
  }
  if (request.template === undefined) return { kind: "siteStarted", how: "blank" };
  const quickStart =
    request.business !== undefined ||
    request.pages !== undefined ||
    request.themeTokens !== undefined ||
    request.about !== undefined;
  return {
    kind: "siteStarted",
    how: quickStart ? "quickStart" : "template",
    template: request.template,
  };
}

/**
 * What the site's calls work with (#2003): all of it the app gives, so none is optional here; a
 * test takes {@link projectDepsForTest}'s stand-ins for what it doesn't check.
 */
export type ProjectDeps = {
  /** The open site, and the sites opened and made here. */
  readonly session: ProjectSession;
  /** The native dialogs the person chooses a site's file in: never a path the renderer sends. */
  readonly dialogs: ProjectDialogs;
  /** Offers a damaged site's backups when it opens as `corrupt` (1.7). */
  readonly recovery: {
    readonly backups: Pick<Backups, "list" | "restore">;
    readonly dialogs: RecoveryDialogs;
  };
  /** The start screen's Recent list (1.8). */
  readonly recent: Pick<RecentSites, "list" | "pathOf" | "remove" | "setPinned" | "clearUnpinned">;
  /**
   * Runs before another site replaces the open one: the renderer saves its last changes and
   * the canvas is captured for the Recent list. `stay` when they can't be saved and the person
   * kept working (#3018): nothing replaces the site then.
   */
  readonly beforeSwitch: () => Promise<LeaveAnswer>;
  /** Reads a template the app ships, which New Site makes a site from (2.14a, 2.15c). */
  readonly template: TemplateReader;
  /**
   * The computer's country (`GB`), for a new site's language (#3092, `new-site.ts`): read as each
   * site is made, and as Start a Site opens, to say which language it would start in (#3150).
   */
  readonly country: () => string;
  /** Asks the renderer to save its last changes, before a copy of the site is saved (4.7). */
  readonly flush: RequestFlush;
  /**
   * The copies kept from before an update (#1525), and the running version, which names the
   * releases that wrote a copy's format.
   */
  readonly keptCopies: {
    readonly backups: Pick<Backups, "keptBeforeUpdate">;
    readonly version: string;
  };
  /**
   * Tells the window the person has chosen a file in a dialog here, so it says the site is
   * opening only from then, never while the dialog is up (#1745).
   */
  readonly chosen: () => void;
  /**
   * Tells the window main asks the person something again before the site opens: Open Site from
   * ZIP's Save dialog, or a damaged site's backups. It hides its notice until `chosen` (#1788).
   */
  readonly asking: () => void;
  /**
   * Main's one switch of site at a time (#1778), shared with a site the system hands over, so
   * neither opens over the other. Each switch runs in it from `beforeSwitch` on; the dialogs
   * before it don't.
   */
  readonly queue: OpenQueue;
  /**
   * Opens or makes a site for the page that asked, its dialogs included, so its answer isn't lost
   * when another site replaces that page meanwhile (#3162).
   */
  readonly forPage: (work: () => Promise<ProjectResult>) => Promise<ProjectResult>;
};

/**
 * The site's calls as a feature (#2003). The renderer never sends a file path: the main process
 * asks the person with a native dialog, so a compromised renderer cannot open or overwrite
 * arbitrary files.
 */
export function projectFeature(deps: ProjectDeps): CallsFeature {
  return {
    register(ipc, isTrustedSender) {
      const {
        session,
        dialogs,
        recovery,
        recent,
        beforeSwitch,
        queue,
        forPage,
        flush,
        keptCopies,
        template,
        country,
      } = deps;
      // The quick start's *Tell us about your business* (QS-7, #873), for the site it made: held
      // here until that opening's editor takes it or another site opens here; only that opening can
      // take it. The new site's file keeps it as its style brief (AS-1, 5.54, `makeNewSite`), which
      // the person sees and changes in Site Settings. Never logged.
      let about: { readonly sessionId: string; readonly text: string } | undefined;
      /**
       * A switch's result when a later one took its place while it waited (#1778), or the person
       * kept the open site (#3018).
       */
      const canceled = (): ProjectResult => ({ status: "canceled" });
      /**
       * A question main asks during an open, with the window's notice hidden while it's up (#1788).
       */
      const asked =
        <A extends unknown[], R>(question: (...args: A) => Promise<R>) =>
        async (...args: A): Promise<R> => {
          deps.asking();
          try {
            return await question(...args);
          } finally {
            deps.chosen();
          }
        };
      const recoveryAsked = {
        backups: recovery.backups,
        dialogs: {
          ask: asked((backups: Parameters<RecoveryDialogs["ask"]>[0]) =>
            recovery.dialogs.ask(backups),
          ),
          chooseBackup: asked((folder: string) => recovery.dialogs.chooseBackup(folder)),
        },
      };
      const open = (path: string) =>
        queue.run(async () => {
          if ((await beforeSwitch()) === "stay") return canceled();
          about = undefined;
          const began = performance.now();
          const result = await openOrRecover(
            session,
            path,
            recoveryAsked.backups,
            recoveryAsked.dialogs,
          );
          if (result.status === "opened") {
            recordUsage({ kind: "siteOpened", ms: performance.now() - began });
          }
          return result;
        }, canceled);
      /** The open site's copy from before an update, for the opening `sessionId`, if it has one. */
      const keptCopyOf = (sessionId: string) => {
        const projectId = session.projectId();
        const sitePath = session.currentPath();
        if (session.staleReason(sessionId) !== undefined) return undefined;
        if (projectId === undefined || sitePath === undefined) return undefined;
        return keptCopies.backups.keptBeforeUpdate(projectId, sitePath);
      };
      registerDomain(ipc, isTrustedSender, projectChannels, {
        create: (request) =>
          forPage(async () => {
            const path = await dialogs.chooseNewProjectPath(request.name);
            if (path === undefined) {
              return { status: "canceled" };
            }
            deps.chosen();
            return queue.run(async () => {
              if ((await beforeSwitch()) === "stay") return canceled();
              about = undefined;
              const result = await session.create(path, {
                name: request.name,
                build: (writer, at) => makeNewSite(writer, at, request, template, country()),
              });
              if (result.status === "opened" && request.about !== undefined) {
                about = { sessionId: result.project.sessionId, text: request.about };
              }
              if (result.status === "opened") recordUsage(siteStarted(request));
              return result;
            }, canceled);
          }),
        // Every template is stored in plain English (`new-site.test.ts`).
        newSiteLanguage: () => newSiteLanguage("en", country()),
        // Once, and only to the editor of the opening it was given for.
        takeBusinessAbout: (sessionId) => {
          const held = about;
          if (held === undefined || held.sessionId !== sessionId) return null;
          about = undefined;
          return session.staleReason(sessionId) === undefined ? held.text : null;
        },
        open: () =>
          forPage(async () => {
            const path = await dialogs.chooseProjectToOpen();
            if (path === undefined) return { status: "canceled" };
            deps.chosen();
            return open(path);
          }),
        // Save a Copy as ZIP… (4.7): the site with its last changes, where the person chooses. A
        // copy of the site the renderer was loaded for: never of one a hand-off opened meanwhile
        // (#663).
        saveZip: withSite(
          session,
          async (sessionId) => {
            const current = session.current();
            if (current === null) return { status: "failed", reason: "no-site" };
            // Before it asks where, so nobody chooses a file for a copy that can't be made (#3018).
            const unsaved = await saveFirst(flush);
            if (unsaved !== undefined) return { status: "failed", reason: unsaved };
            const path = await dialogs.chooseSiteZipToSave(current.name);
            if (path === undefined) return { status: "canceled" };
            // The window says it's saving, if it takes long, from here on (#3162).
            deps.chosen();
            // And again: an AI app can change the site while the dialog is up.
            const since = await saveFirst(flush);
            if (since !== undefined) return { status: "failed", reason: since };
            // Asked again after the dialog and the flush, which a hand-off can come during (R6).
            return session.forSession(sessionId).saveSiteZip(path);
          },
          staleCanceled,
        ),
        // The copy from before an update (#1525): whether the open site has one.
        keptCopy: async (sessionId) => {
          const kept = keptCopyOf(sessionId);
          if (kept === undefined) return { status: "none" };
          const releases = releasesThatOpen(kept, keptCopies.version);
          return {
            status: "kept",
            first: releases?.first ?? null,
            last: releases?.last ?? null,
            keptAt: kept.keptAt.toISOString(),
            size: kept.size,
          };
        },
        // Save the Copy from Before the Update… (#1525): the kept file, byte for byte, where the
        // person chooses; never opened or migrated, so the older Webforge opens it.
        saveKeptCopy: withSite(
          session,
          async (sessionId) => {
            const current = session.current();
            if (current === null) return { status: "failed", reason: "no-site" };
            const kept = keptCopyOf(sessionId);
            if (kept === undefined) {
              return { status: "failed", reason: "no-copy" };
            }
            const releases = releasesThatOpen(kept, keptCopies.version);
            const name = safeFileName(current.name, t("site.untitledName"));
            const path = await dialogs.chooseKeptCopyToSave(
              releases === undefined
                ? t("site.keptCopy.fileNameUndated", { name })
                : t("site.keptCopy.fileName", {
                    name,
                    versions:
                      releases.first === releases.last
                        ? releases.first
                        : t("site.keptCopy.versions", releases),
                  }),
            );
            if (path === undefined) return { status: "canceled" };
            // Never over the open site's own file, which the store has open and would go on
            // writing.
            const open = session.currentPath();
            if (open !== undefined && samePath(open, path))
              return { status: "failed", reason: "open-site" };
            deps.chosen();
            try {
              // Whole or not at all, and safe over the kept copy itself, or a link to it (#2468).
              await writeInPlace(path, async (temp) => copyContents(kept.path, temp));
              return { status: "saved", fileName: basename(path) };
            } catch (error) {
              logFailure("Webforge could not save the copy from before the update", error);
              return { status: "failed", reason: "unknown" };
            }
          },
          staleCanceled,
        ),
        // Open Site from ZIP… (4.7): the ZIP checked before anything else is asked, then saved as a
        // new site where the person chooses, named as it was.
        openZip: () =>
          forPage(async () => {
            const zipPath = await dialogs.chooseSiteZipToOpen();
            if (zipPath === undefined) return { status: "canceled" };
            // The ZIP chosen: the window says the site is opening while a large one is read (#1788).
            deps.chosen();
            const site = await readSiteZipFile(zipPath);
            if ("reason" in site) return { status: "failed", reason: site.reason };
            // Where to save it is the person's to choose: nothing shows under that dialog.
            deps.asking();
            const path = await dialogs.chooseNewProjectPath(site.name);
            if (path === undefined) return { status: "canceled" };
            deps.chosen();
            return queue.run(async () => {
              if ((await beforeSwitch()) === "stay") return canceled();
              about = undefined;
              return session.create(path, {
                name: site.name,
                fill: async ({ store }) => fillFromSiteZip(store, site),
              });
            }, canceled);
          }),
        listRecent: () => recent.list(session.currentPath()),
        openRecent: (id) =>
          forPage(async () => {
            const path = await recent.pathOf(id);
            if (path === undefined) {
              return { status: "failed", reason: "not-found" };
            }
            const result = await open(path);
            if (result.status === "failed" && result.reason === "not-found") {
              await recent.remove(id);
            }
            return result;
          }),
        pinRecent: async (id, pinned) => {
          await recent.setPinned(id, pinned);
        },
        removeRecent: async (id) => {
          await recent.remove(id);
        },
        clearRecent: async () => {
          await recent.clearUnpinned();
        },
        // File › Close Site (#1016): saved and its canvas kept for Recent, as before a switch, then
        // closed. Only by the editor loaded for the site open now: one a hand-off replaced closes
        // nothing.
        close: (sessionId) =>
          queue.run(
            async () => {
              // Asked again once its turn comes, not before (R6): a site handed over meanwhile is
              // never closed by it.
              if (session.staleReason(sessionId) !== undefined) return "closed";
              if ((await beforeSwitch()) === "stay") return "kept";
              about = undefined;
              await session.close();
              return "closed";
            },
            // Dropped while it waited: not closed by this, and what took its place says the rest.
            () => "kept",
          ),
        getCurrent: () => session.current(),
        // As the window starts. A site that can't be read isn't left open behind the start screen,
        // which says why (#3162): Recent would mark it as the open one, and a save could reach it.
        readSite: async () => {
          const opening = session.current()?.sessionId;
          let read: ReadSiteResult;
          try {
            read = await session.readSite();
          } catch (error) {
            // Not the site's own fault as far as anyone can tell: a drive that has gone, say.
            logFailure("Webforge could not read the site", error);
            read = { status: "failed", reason: "invalid" };
          }
          if (read.status === "failed" && opening !== undefined) await session.closeUnread(opening);
          return read;
        },
        // Only from a renderer loaded for the site open now (R6): a save on its way while another
        // site replaced it is refused, now and again once the store gate lets it in (R13b).
        commit: async (sessionId, changes) => {
          const reason = session.staleReason(sessionId);
          const result =
            reason === undefined
              ? await session.commit(changes, sessionId)
              : ({ status: "failed", reason } as const);
          // Why a save failed, by its reason, in the usage summary (5.40). Another site opening
          // meanwhile isn't a failure of saving.
          if (result.status === "failed" && result.reason !== "stale-session") {
            recordUsage({ kind: "saveFailed", reason: result.reason });
          }
          return result;
        },
        getUiState: () => session.uiState(),
        setUiState: withSite(
          session,
          (sessionId, state) => session.setUiState(state, sessionId),
          staleFailure,
        ),
      });
    },
  };
}
