import { LOADING_DELAY_MS, toast } from "@webforge/editor-ui";
import { formatFileSize, refusal, t } from "@webforge/i18n";
import { restoreSite, type SiteDoc, VERSION_NAME_MAX } from "@webforge/model";
import { siteWithCleanRichText } from "@webforge/site-components";
import { componentsFor } from "../../shared/component-list.js";
import type { PreviewApi } from "../../shared/ipc/preview.js";
import type { ProjectFailureReason } from "../../shared/ipc/project.js";
import type {
  RequestedVersionReason,
  SaveVersionResult,
  VersionSummary,
  VersionsApi,
  VersionUpdate,
} from "../../shared/ipc/versions.js";
import { callMain } from "../call-main.js";
import { LABEL_ONLY, skippedAnnouncement } from "../editor/ask-first.js";
import type { EditorSession } from "../editor/editor-session.js";
import type { VersionToRepublish } from "../editor/publish-requests.js";
import type { EditorSelection } from "../editor/selection.js";
import type { VersionActions, VersionList } from "../editor/version-history.js";
import { workingNotice } from "../editor/working-notice.js";
import { contentToDraw } from "../preview/index.js";
import { openSiteWith } from "../start/index.js";
import { fit, newSiteName, previewFailure, savedName, versionName } from "./version-words.js";

/** After the next frame is drawn, or at once where nothing is drawn, as in tests without a page. */
const nextFrame = () =>
  new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame === "undefined") resolve();
    else requestAnimationFrame(() => resolve());
  });

/** Why a version wasn't saved. */
type SaveVersionFailure = Extract<SaveVersionResult, { status: "failed" }>["reason"];

/** What {@link createVersionActions} works with; injectable for tests. */
export type VersionActionsDeps = {
  readonly versions: VersionsApi;
  /** The preview server, which shows a version's site in the browser apart from the live one. */
  readonly preview: Pick<PreviewApi, "openVersion">;
  /** Which opening of the site this window was loaded for (R6). */
  readonly sessionId: () => string;
  readonly session: Pick<EditorSession, "flush" | "sendHeldText" | "edit" | "history" | "ui">;
  readonly list: VersionList;
  /** Starts the window over with the site a version opened as (as New Site does). */
  readonly restart: () => void;
  /** Asks Publish to republish a version: its destinations open, to choose where (4.6b). */
  readonly republish: (version: VersionToRepublish) => void;
  /** Opens Version History, where a version just saved is: the saved notice's button (#1740). */
  readonly showHistory: () => void;
};

/** Why the latest changes stopped `what` (#3018), or `undefined` for another failure. */
function unsavedMessage(
  why: SaveVersionFailure,
  what: "save" | "restore" | "cleanUp",
): string | undefined {
  if (why === "not-saved") return t(`versionHistory.notSaved.${what}`);
  return why === "no-answer" ? t(`versionHistory.noAnswer.${what}`) : undefined;
}

/** A name that fits a version's: `name`, cut to the longest a version may have. */
const fitted = (name: string) => fit(name, VERSION_NAME_MAX).trim();

/**
 * Version History's actions on the open site (F-SITE-4, 4.6), through main's `versions` calls on
 * the opening this window was loaded for. Each ends the canvas's edit in progress first, so a
 * version holds what the person sees; main saves the last changes before it saves a version.
 */
export function createVersionActions(deps: VersionActionsDeps): VersionActions {
  const { versions, preview, sessionId, session, list, restart, republish } = deps;
  // The version before this opening's first unasked theme change, once asked for: a later change
  // waits for it, so the version never holds a change made while it saved.
  let themeVersion: Promise<boolean> | undefined;

  /** Saves a version for `reason`; why not if it wasn't saved. */
  const saveFor = async (
    name: string,
    reason: RequestedVersionReason,
  ): Promise<SaveVersionFailure | undefined> => {
    session.flush();
    // said: versionHistory.saveFailed, versionHistory.restore.notSaved by what was saving.
    const result = await callMain(
      () => versions.save(sessionId(), { name: fitted(name), reason }),
      { context: "versions.save" },
    );
    if (result === undefined) return "unknown";
    if (result.status === "saved") {
      void list.refresh();
      return undefined;
    }
    // A version from moments ago holds the site from before this burst of changes.
    if (result.status === "skipped") return undefined;
    return result.reason;
  };

  /** Version `id`'s site as main reads it; none if the call failed, which is logged. */
  const readSite = (id: string) =>
    // said: versionHistory.unreadable.invalid
    callMain(() => versions.readSite(sessionId(), id), { context: "versions.readSite" });

  /**
   * Version `version`'s site, its rich text as this Webforge stores it, never a version's own
   * markup (S23); none, said why, when it can't be read.
   */
  const siteOf = async (version: VersionSummary): Promise<SiteDoc | undefined> => {
    const read = await readSite(version.id);
    if (read === undefined) {
      toast.error(t("versionHistory.unreadable.invalid"));
      return undefined;
    }
    // Cleaned with the version's own list of components, which may hold some the site doesn't now
    // (C1), as a site opened from its file is.
    if (read.status === "ok") return siteWithCleanRichText(read.site, componentsFor(read.site));
    toast.error(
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
   * shows: no notice. Why it couldn't, for the caller to say; a read-only site says so as its
   * other changes do.
   */
  const change = async (
    version: VersionSummary,
    update: VersionUpdate,
  ): Promise<string | undefined> => {
    // said: versionHistory.updateFailed
    const result = await callMain(() => versions.update(sessionId(), version.id, update), {
      context: "versions.update",
    });
    if (result === undefined) return t("versionHistory.updateFailed");
    void list.refresh();
    // Deleted meanwhile, by an AI app or Clean Up: it leaves the list, so it's said why (#3162).
    if (result.status === "not-found") return t("versionHistory.unreadable.gone");
    if (result.status !== "failed") return undefined;
    return result.reason === "read-only"
      ? refusal("versionHistory.readOnly.change")
      : t("versionHistory.updateFailed");
  };

  return {
    async save(name) {
      const failure = await saveFor(name, "manual");
      if (failure !== undefined) {
        return (
          unsavedMessage(failure, "save") ??
          (failure === "read-only"
            ? refusal("versionHistory.readOnly")
            : t("versionHistory.saveFailed"))
        );
      }
      // It worked, and where the version is now (#1740).
      toast.success(t("versionHistory.saved", { name: fitted(name) }), {
        description: t("versionHistory.savedNext"),
        action: { label: t("versionHistory.savedOpen"), onClick: deps.showHistory },
      });
      return undefined;
    },

    async addPicture(id, pageId) {
      // Quietly: the version is saved, and a version without a picture is listed as before.
      const read = await readSite(id);
      if (read?.status !== "ok") return false;
      // silent: the version is saved, and is listed without a picture.
      const added = await callMain(
        async () => {
          const library = componentsFor(read.site);
          const site = siteWithCleanRichText(read.site, library);
          const { content, page } = contentToDraw(site, library, pageId);
          return versions.addPicture(sessionId(), id, content, page);
        },
        { context: "versions.addPicture" },
      );
      if (added?.status !== "added") return false;
      void list.refresh();
      return true;
    },

    async preview(version) {
      const site = await siteOf(version);
      if (site === undefined) return false;
      const { content, page } = contentToDraw(
        site,
        componentsFor(site),
        session.ui.getState().pageId,
      );
      const result = await callMain(() => preview.openVersion(sessionId(), content, page), {
        context: "versions.preview",
        failed: t("versionHistory.previewFailed"),
      });
      // A failed call has been said.
      if (result === undefined) return false;
      if (result.status === "opened") return true;
      toast.error(previewFailure(result, site));
      return false;
    },

    async restore(version, { unasked = false } = {}) {
      const name = versionName(version);
      session.flush();
      // Said once it takes over a second (#1745). It can't be stopped: it reads the version, saves
      // the site as it is, then swaps it in one step, seconds at most on a large site.
      const done = workingNotice(t("versionHistory.restoring", { name }), {
        after: LOADING_DELAY_MS,
      });
      try {
        const read = await siteOf(version);
        if (read === undefined) return false;
        // The site as it is now, so the restore can be gone back on even past Undo History.
        const failure = await saveFor("", "before-restore");
        if (failure !== undefined) {
          toast.error(unsavedMessage(failure, "restore") ?? t("versionHistory.restore.notSaved"));
          return false;
        }
        const label = t("versionHistory.history.restored", { name });
        // The text being typed on the canvas reaches the document first, as its own step, and the
        // restore straight after, nothing awaited between: the version may bring another list of
        // components (C1, #2159), and the canvas draws its page and its list together.
        await session.sendHeldText();
        session.edit("root", label, (draft) => restoreSite(draft, read), {
          selectionAfter: selectionIn(read),
          apply: true,
          // Not asked (#2543): its notice is the step's own label, with Undo, which says what the
          // success's "Undo puts the site back" would have.
          ...(unasked ? { announce: skippedAnnouncement(label, LABEL_ONLY) } : {}),
        });
        // Once the site is swapped and its page drawn, the notice gives way to the result.
        await nextFrame();
      } finally {
        done();
      }
      if (!unasked) toast.success(t("versionHistory.restored", { name }));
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
      if (next === (version.renamed ?? "")) return undefined;
      return change(version, { name: next });
    },

    async keep(version, kept) {
      const failure = await change(version, { kept });
      if (failure !== undefined) toast.error(failure);
      return failure === undefined;
    },

    async remove(version) {
      const name = versionName(version);
      const failed = t("versionHistory.deleteFailed");
      const result = await callMain(() => versions.delete(sessionId(), version.id), {
        context: "versions.delete",
        failed,
      });
      if (result === undefined) return false;
      void list.refresh();
      if (result.status === "failed") {
        toast.error(failed);
        return false;
      }
      // One already gone is as the person wanted.
      toast.success(t("versionHistory.deleted", { name }));
      return true;
    },

    async openAsNewSite(version) {
      session.flush();
      const site = session.history.document.getState().settings.general.name;
      const name = newSiteName(site, versionName(version));
      // As every other open (#1788): it waits for one already going, says nothing while its Save
      // dialog is up, says it's opening once a file is chosen, and starts the window over after.
      let failed: ProjectFailureReason | undefined;
      const outcome = await openSiteWith(
        async () => {
          const result = await versions.openAsNewSite(sessionId(), version.id, name);
          if (result.status === "failed") failed = result.reason;
          return result;
        },
        restart,
        { choosing: true },
      );
      if (outcome.status !== "failed") return;
      // A version deleted meanwhile is said as Version History says it.
      toast.error(failed === "not-found" ? t("versionHistory.openFailed.gone") : outcome.message);
    },

    async cleanUp() {
      session.flush();
      const done = workingNotice(t("versionHistory.cleaningUp"));
      try {
        const result = await callMain(() => versions.cleanUp(sessionId()), {
          context: "versions.cleanUp",
          failed: t("versionHistory.cleanUpFailed"),
        });
        if (result === undefined) return false;
        if (result.status === "failed") {
          toast.error(
            unsavedMessage(result.reason, "cleanUp") ??
              (result.reason === "read-only"
                ? refusal("versionHistory.readOnly")
                : t("versionHistory.cleanUpFailed")),
          );
          return false;
        }
        toast.success(
          result.freedBytes > 0
            ? t("versionHistory.cleanedUp", { size: formatFileSize(result.freedBytes) })
            : t("versionHistory.nothingToCleanUp"),
        );
        return true;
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
