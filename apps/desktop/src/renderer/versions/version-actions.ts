import { LOADING_DELAY_MS } from "@webforge/editor-ui";
import { formatFileSize, t } from "@webforge/i18n";
import { restoreSite, type SiteDoc, VERSION_NAME_MAX } from "@webforge/model";
import { siteContentFor, siteWithCleanRichText } from "@webforge/site-components";
import type { PreviewApi } from "../../shared/ipc/preview.js";
import type { ProjectFailureReason } from "../../shared/ipc/project.js";
import type {
  RequestedVersionReason,
  VersionSummary,
  VersionsApi,
  VersionUpdate,
} from "../../shared/ipc/versions.js";
import { LABEL_ONLY, skippedAnnouncement } from "../editor/ask-first.js";
import type { EditorSession } from "../editor/editor-session.js";
import type { VersionToRepublish } from "../editor/publish-requests.js";
import type { EditorSelection } from "../editor/selection.js";
import type { VersionActions, VersionList } from "../editor/version-history.js";
import { reportFailure } from "../log.js";
import { previewPageOf } from "../preview/index.js";
import { openSiteWith } from "../start/index.js";
import { fit, newSiteName, savedName, versionName } from "./version-words.js";

/** What the person is told: a toast in the app. */
/** What a notice says next, and its button, if it has one (#1740). */
type NoticeNext = {
  readonly description: string;
  readonly action?: { readonly label: string; readonly onClick: () => void };
};

type VersionNotices = {
  readonly success: (message: string, next?: NoticeNext) => void;
  readonly error: (message: string) => void;
  /**
   * Says something is under way until the returned function is called; with `after`, only once it
   * has gone on that long (#1745), so quicker work shows nothing flash past.
   */
  readonly working: (message: string, options?: { readonly after?: number }) => () => void;
};

/** After the next frame is drawn, or at once where nothing is drawn, as in tests without a page. */
const nextFrame = () =>
  new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame === "undefined") resolve();
    else requestAnimationFrame(() => resolve());
  });

/** What {@link createVersionActions} works with; injectable for tests. */
export type VersionActionsDeps = {
  readonly versions: VersionsApi;
  /** The preview server, which shows a version's site in the browser apart from the live one. */
  readonly preview: Pick<PreviewApi, "openVersion">;
  /** Which opening of the site this window was loaded for (R6). */
  readonly sessionId: () => string;
  readonly session: Pick<EditorSession, "flush" | "edit" | "history" | "ui" | "library">;
  readonly list: VersionList;
  readonly notify: VersionNotices;
  /** Starts the window over with the site a version opened as (as New Site does). */
  readonly restart: () => void;
  /** Asks Publish to republish a version: its destinations open, to choose where (4.6b). */
  readonly republish: (version: VersionToRepublish) => void;
  /** Opens Version History, where a version just saved is: the saved notice's button (#1740). */
  readonly showHistory: () => void;
};

/** A name that fits a version's: `name`, cut to the longest a version may have. */
const fitted = (name: string) => fit(name, VERSION_NAME_MAX).trim();

/**
 * Version History's actions on the open site (F-SITE-4, 4.6), through main's `versions` calls on
 * the opening this window was loaded for. Each ends the canvas's edit in progress first, so a
 * version holds what the person sees; main saves the last changes before it saves a version.
 */
export function createVersionActions(deps: VersionActionsDeps): VersionActions {
  const { versions, preview, sessionId, session, list, notify, restart, republish } = deps;
  // The version before this opening's first unasked theme change, once asked for: a later change
  // waits for it, so the version never holds a change made while it saved.
  let themeVersion: Promise<boolean> | undefined;

  /** Saves a version for `reason`; the failure's message if it wasn't saved. */
  const saveFor = async (
    name: string,
    reason: RequestedVersionReason,
  ): Promise<string | undefined> => {
    session.flush();
    try {
      const result = await versions.save(sessionId(), { name: fitted(name), reason });
      if (result.status === "saved") {
        void list.refresh();
        return undefined;
      }
      // A version from moments ago holds the site from before this burst of changes.
      if (result.status === "skipped") return undefined;
      return result.reason === "read-only"
        ? t("versionHistory.readOnly")
        : t("versionHistory.saveFailed");
    } catch (error) {
      reportFailure("versions.save", error);
      return t("versionHistory.saveFailed");
    }
  };

  /** Version `id`'s site as main reads it; none if the call failed, which is logged. */
  const readSite = async (id: string) => {
    try {
      return await versions.readSite(sessionId(), id);
    } catch (error) {
      reportFailure("versions.readSite", error);
      return undefined;
    }
  };

  /**
   * Version `version`'s site, its rich text as this Webforge stores it, never a version's own
   * markup (S23); none, said why, when it can't be read.
   */
  const siteOf = async (version: VersionSummary): Promise<SiteDoc | undefined> => {
    const read = await readSite(version.id);
    if (read === undefined) {
      notify.error(t("versionHistory.unreadable.invalid"));
      return undefined;
    }
    if (read.status === "ok") return siteWithCleanRichText(read.site, session.library);
    notify.error(
      read.status === "not-found"
        ? t("versionHistory.unreadable.gone")
        : read.status === "unreadable" && read.reason === "newer-format"
          ? t("versionHistory.unreadable.newer")
          : read.status === "unreadable" && read.reason === "older-format"
            ? t("versionHistory.unreadable.older")
            : t("versionHistory.unreadable.invalid"),
    );
    return undefined;
  };

  /** Where the editor goes after a restore: the page shown, or the home page if it's gone. */
  const selectionIn = (site: SiteDoc): EditorSelection => {
    const { pageId, viewport } = session.ui.getState();
    const shown = Object.hasOwn(site.pages, pageId) ? pageId : site.homePageId;
    return { pageId: shown, nodeId: null, viewport };
  };

  /**
   * Renames or keeps `version` (#1484, #1494), then lists the versions again, where the change
   * shows: no notice. A read-only site says so as its other changes do.
   */
  const change = async (version: VersionSummary, update: VersionUpdate): Promise<boolean> => {
    try {
      const result = await versions.update(sessionId(), version.id, update);
      void list.refresh();
      if (result.status !== "failed") return true;
      notify.error(
        t(
          result.reason === "read-only"
            ? "versionHistory.readOnly.change"
            : "versionHistory.updateFailed",
        ),
      );
      return false;
    } catch (error) {
      reportFailure("versions.update", error);
      notify.error(t("versionHistory.updateFailed"));
      return false;
    }
  };

  return {
    async save(name) {
      const failure = await saveFor(name, "manual");
      if (failure !== undefined) {
        notify.error(failure);
        return false;
      }
      // It worked, and where the version is now (#1740).
      notify.success(t("versionHistory.saved", { name: fitted(name) }), {
        description: t("versionHistory.savedNext"),
        action: { label: t("versionHistory.savedOpen"), onClick: deps.showHistory },
      });
      return true;
    },

    async addPicture(id, pageId) {
      // Quietly: the version is saved, and a version without a picture is listed as before.
      const read = await readSite(id);
      if (read?.status !== "ok") return false;
      try {
        const site = siteWithCleanRichText(read.site, session.library);
        const page = previewPageOf(site, pageId);
        const added = await versions.addPicture(
          sessionId(),
          id,
          siteContentFor(site, session.library),
          page,
        );
        if (added.status !== "added") return false;
      } catch (error) {
        reportFailure("versions.addPicture", error);
        return false;
      }
      void list.refresh();
      return true;
    },

    async preview(version) {
      const site = await siteOf(version);
      if (site === undefined) return false;
      const page = previewPageOf(site, session.ui.getState().pageId);
      try {
        if (
          (await preview.openVersion(sessionId(), siteContentFor(site, session.library), page)) ===
          "opened"
        ) {
          return true;
        }
      } catch (error) {
        reportFailure("versions.preview", error);
      }
      notify.error(t("versionHistory.previewFailed"));
      return false;
    },

    async restore(version, { unasked = false } = {}) {
      const name = versionName(version);
      session.flush();
      // Said once it takes over a second (#1745). It can't be stopped: it reads the version, saves
      // the site as it is, then swaps it in one step, seconds at most on a large site.
      const done = notify.working(t("versionHistory.restoring", { name }), {
        after: LOADING_DELAY_MS,
      });
      try {
        const read = await siteOf(version);
        if (read === undefined) return false;
        // The site as it is now, so the restore can be gone back on even past Undo History.
        if ((await saveFor("", "before-restore")) !== undefined) {
          notify.error(t("versionHistory.restore.notSaved"));
          return false;
        }
        session.edit(
          "root",
          t("versionHistory.history.restored", { name }),
          (draft) => restoreSite(draft, read),
          {
            selectionAfter: selectionIn(read),
            apply: true,
            // Not asked (#2543): its notice, with Undo, says what the success would have.
            ...(unasked
              ? {
                  announce: skippedAnnouncement(t("versionHistory.restored", { name }), LABEL_ONLY),
                }
              : {}),
          },
        );
        // Once the site is swapped and its page drawn, the notice gives way to the result.
        await nextFrame();
      } finally {
        done();
      }
      if (!unasked) notify.success(t("versionHistory.restored", { name }));
      return true;
    },

    republish(version) {
      republish({ id: version.id, name: versionName(version) });
    },

    async rename(version, name) {
      // The name it was saved with is its own again: no name of the person's. Nothing to send
      // while that is the name it has.
      const typed = name.trim();
      const next = typed === savedName(version) ? "" : typed;
      if (next === (version.renamed ?? "")) return true;
      return change(version, { name: next });
    },

    keep(version, kept) {
      return change(version, { kept });
    },

    async remove(version) {
      const name = versionName(version);
      try {
        const result = await versions.delete(sessionId(), version.id);
        void list.refresh();
        if (result.status === "failed") {
          notify.error(t("versionHistory.deleteFailed"));
          return false;
        }
        // One already gone is as the person wanted.
        notify.success(t("versionHistory.deleted", { name }));
        return true;
      } catch (error) {
        reportFailure("versions.delete", error);
        notify.error(t("versionHistory.deleteFailed"));
        return false;
      }
    },

    async openAsNewSite(version) {
      session.flush();
      const site = session.history.document.getState().settings.general.name;
      const name = newSiteName(site, versionName(version));
      // As every other open (#1788): it waits for one already going, says nothing while its Save
      // dialog is up, says it's opening once a file is chosen, and starts the window over after.
      let failed: ProjectFailureReason | undefined;
      const message = await openSiteWith(
        async () => {
          const result = await versions.openAsNewSite(sessionId(), version.id, name);
          if (result.status === "failed") failed = result.reason;
          return result;
        },
        restart,
        { choosing: true },
      );
      if (message === undefined) return;
      // A version deleted meanwhile is said as Version History says it.
      notify.error(failed === "not-found" ? t("versionHistory.openFailed.gone") : message);
    },

    async cleanUp() {
      session.flush();
      const done = notify.working(t("versionHistory.cleaningUp"));
      try {
        const result = await versions.cleanUp(sessionId());
        if (result.status === "failed") {
          notify.error(
            result.reason === "read-only"
              ? t("versionHistory.readOnly")
              : t("versionHistory.cleanUpFailed"),
          );
          return false;
        }
        notify.success(
          result.freedBytes > 0
            ? t("versionHistory.cleanedUp", { size: formatFileSize(result.freedBytes) })
            : t("versionHistory.nothingToCleanUp"),
        );
        return true;
      } catch (error) {
        reportFailure("versions.cleanUp", error);
        notify.error(t("versionHistory.cleanUpFailed"));
        return false;
      } finally {
        done();
        void list.refresh();
      }
    },

    async beforeSiteWide(action, { asked }) {
      // The change goes ahead either way: it's one undo step, and the daily version holds the day.
      if (asked) {
        await saveFor(
          action.version ?? t("versionHistory.beforeAction", { action: action.confirm }),
          "before-site-wide",
        );
        return;
      }
      if (themeVersion === undefined || !(await themeVersion)) {
        const saving = saveFor(t("versionHistory.beforeThemeChanges"), "before-site-wide").then(
          (failure) => failure === undefined,
        );
        themeVersion = saving;
        // One that wasn't saved is tried again at the next change.
        if (!(await saving)) themeVersion = undefined;
      }
    },
  };
}
