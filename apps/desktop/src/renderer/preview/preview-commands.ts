import { LOADING_DELAY_MS, toast } from "@webforge/editor-ui";
import { plural, reason, t } from "@webforge/i18n";
import { type PageId, pagePath, type SiteDoc, unpublishedRoots } from "@webforge/model";
import { type ComponentLibrary, siteContentFor } from "@webforge/site-components";
import type { StoreApi } from "zustand/vanilla";
import { DEVICE_SIZE } from "../../shared/ipc/prefs.js";
import type {
  PageFileKind,
  PreviewApi,
  PreviewPage,
  SavePageProgress,
  SavePageResult,
} from "../../shared/ipc/preview.js";
import type { SiteContent } from "../../shared/ipc/site.js";
import { callMain } from "../call-main.js";
import { buildProgressText, followOperation, runWithProgress } from "../editor/build-flow.js";
import type { CodeDecision } from "../editor/code-trust.js";
import { disposers } from "../editor/disposers.js";
import type { EditorSession } from "../editor/editor-session.js";
import { createGenerations } from "../editor/generations.js";
import { namedInFailure, namedNotDrawn } from "../editor/image-file-name.js";
import { showElement } from "../editor/show-element.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { availability, type CommandRegistry } from "../shell/commands.js";
import type { PhoneState } from "./PhonePreviewDialog.js";

/** At most one change of the site sent in this long: the first at once, the last at its end. */
export const PREVIEW_UPDATE_MS = 100;

/**
 * What the preview leaves out of the page it opened at (#1512): how many elements aren't published,
 * in words, and **Show**, which selects the first on the canvas.
 */
type LeftOut = { readonly description: string; readonly show: () => void };

/** What the preview commands work on and with. */
export type PreviewCommandsDeps = {
  readonly session: Pick<EditorSession, "history" | "ui" | "showPage" | "select">;
  /** The site's components, as the session has them when a preview is drawn (#2158). */
  readonly library: () => ComponentLibrary;
  readonly api: PreviewApi;
  /** The opening of the site this page was loaded for, sent with the site (R6, #663). */
  readonly sessionId: () => string;
  /** The phone dialog's state: the Preview on Phone command opens it. */
  readonly phone: StoreApi<PhoneState>;
  /**
   * Tells the person something worked: the preview opened in their browser (#1009), with what it
   * leaves out of the page, if anything (#1512).
   */
  readonly tell: (message: string, leftOut?: LeftOut) => void;
  /** The width of the device the canvas shows, in CSS pixels: a page is saved at it (5.22). */
  readonly width: () => number;
  /**
   * Asks about the site's code its owner hasn't written here or confirmed (#649), before a preview
   * runs it in their browser or on their phone.
   */
  readonly confirmCode: (site: SiteDoc) => Promise<CodeDecision>;
  /**
   * Calls `listener` when more of the site's code is trusted, which the preview then builds with:
   * code the owner has just written is trusted a moment after their last change (#649).
   */
  readonly onCodeTrusted: (listener: () => void) => () => void;
};

/** The file of page `pageId` in the preview, as the build names it: `index.html`, `about.html`. */
export function previewPageOf(site: SiteDoc, pageId: PageId): PreviewPage {
  const page = site.pages[pageId];
  return page === undefined ? "index.html" : `${pagePath(page, site.homePageId)}.html`;
}

/**
 * What main builds and draws page `pageId` of `site` from, as it is published (#2129): a version's
 * picture, a version previewed, and a site's picture in the Recent list.
 */
export function contentToDraw(
  site: SiteDoc,
  library: ComponentLibrary,
  pageId: PageId,
): { readonly content: SiteContent; readonly page: PreviewPage } {
  return { content: siteContentFor(site, library), page: previewPageOf(site, pageId) };
}

/** What saving a page has reached, under the notice's "Saving the page…" (#2909). */
function saveProgressText(progress: SavePageProgress): string {
  switch (progress.stage) {
    case "starting":
    case "drawing":
      return t(`preview.save.${progress.stage}`);
    default:
      return buildProgressText(progress);
  }
}

/**
 * What the person is told once a page is saved as a picture or a PDF, or why it wasn't: a PDF that
 * couldn't be made offers the picture instead (#1508).
 */
function savedWords(
  result: SavePageResult,
  width: number,
  kind: PageFileKind,
  site: SiteDoc,
): readonly [string, string] | string {
  if (result.status === "canceled") return "";
  if (result.status === "saved") {
    return [
      t("preview.save.saved", { name: result.fileName }),
      result.cut ? t("preview.save.cut") : t("preview.save.savedDescription", { width }),
    ];
  }
  switch (result.reason) {
    case "not-allowed":
      return t("preview.save.notAllowed");
    case "disk-full":
      return t("preview.save.diskFull");
    case "write":
      return t("preview.save.writeFailed");
    case "draw":
      return kind === "pdf" ? t("preview.save.pdfFailed") : t("preview.save.drawFailed");
    case "not-drawn":
      return t("preview.save.not-drawn", namedNotDrawn(result));
    case "reserved-name":
    case "unreadable-image":
    case "image-too-tall":
      return t(`preview.save.${result.reason}`, namedInFailure(result, site));
  }
}

/**
 * Registers File → Preview (the title bar's Preview button, Ctrl/Cmd+I) and File → Preview on
 * Phone… (3.2, F-PV-1), and Save Page as Image… and Save Page as PDF… (5.22, OL-9), the page shown
 * as Preview builds it at the canvas's device width. Each first asks about code the owner hasn't
 * written here or confirmed (#649). Preview opens the site at the page shown in the default
 * browser. Once
 * either has run, the preview follows the editor: each change of the site goes to it, at most one
 * every {@link PREVIEW_UPDATE_MS} (the first at once, so a lone change shows at once), and the page
 * shown, so the browser goes there. Returns a function that removes them and stops following.
 */
export function registerPreviewCommands(
  registry: CommandRegistry,
  deps: PreviewCommandsDeps,
): () => void {
  const { session, library, api, sessionId, phone, tell, confirmCode, onCodeTrusted } = deps;
  /**
   * Runs `start` once code to trust is confirmed (#649). Declined, or when it couldn't be asked,
   * which says `failed` (#3138), nothing starts, which `notStarted` hears.
   */
  const afterCode = (failed: string, start: () => void, notStarted?: () => void) => {
    const asked = async () => {
      const { go } = await confirmCode(site());
      if (go) start();
      return go;
    };
    void callMain(asked, { context: "preview.code", failed }).then((started) => {
      if (started !== true) notStarted?.();
    });
  };
  const site = () => session.history.document.getState();
  // Draft pages too (G37, #864), out of the menu: a draft is checked in a browser before it's
  // published, and the menu is as it will be.
  const content = () => siteContentFor(site(), library(), { drafts: true });
  const page = () => previewPageOf(site(), session.ui.getState().pageId);
  /** What page `pageId` leaves out (#1512), as the preview opened at it: nothing, if it has none. */
  const leftOutOf = (pageId: PageId): LeftOut | undefined => {
    const roots = unpublishedRoots(site(), { page: pageId });
    const [first] = roots;
    if (first === undefined) return undefined;
    return {
      description: plural("preview.unpublished", roots.length),
      show: () => {
        // It may have gone since: then there's nothing to select.
        showElement(session, first.on, first.node.props.id);
      },
    };
  };

  let following: (() => void) | undefined;

  // Each run of Preview on Phone… sets its dialog until the dialog closes or the command runs again
  // (#2581): a run the person closed on, or one a later run overtook, shows nothing in the opening
  // after. It's closed in two places (the window's dialogs, and its own), so its change to closed
  // ends the run here.
  const phoneRuns = createGenerations(phone);
  // The latest run, for the phone's commands: a run closed on still gives them its address (main
  // listens either way), but not one a later run overtook, or one that answers once removed.
  let latestRun = 0;
  const stopEndingRuns = phone.subscribe((now, before) => {
    if (now.status === "closed" && before.status !== "closed") phoneRuns.end();
  });

  // Stop Phone Preview (3.2): registered while a phone can open the preview, so the title bar
  // shows it is on, and in the File menu; it stops only the phone's listener. Show Phone Preview…
  // goes with it, in the command box: the dialog again, with the running preview's address, for the
  // title bar's cue, without taking the site again (#1438).
  let stopping: (() => void) | undefined;
  const phoneOff = () => {
    stopping?.();
    stopping = undefined;
  };
  const phoneOn = (address: Extract<PhoneState, { status: "ready" }>) => {
    // A new address replaces the last: the commands show the one a phone can open now.
    phoneOff();
    const removers = disposers(
      registry.register({
        id: COMMAND_IDS.stopPhonePreview,
        label: t("command.stopPhonePreview"),
        menu: "file",
        run: () => {
          // Said and logged (#2611): the phone's commands stay, so Stop can be tried again (#2596).
          void callMain(() => api.stopPhone(), {
            context: "preview.stopPhone",
            failed: t("preview.phone.stopFailed"),
          }).then((stopped) => {
            if (stopped === undefined) return;
            phoneOff();
            if (phone.getState().status === "ready") phone.setState({ status: "closed" }, true);
          });
        },
      }),
      registry.register({
        id: COMMAND_IDS.showPhonePreview,
        label: t("command.showPhonePreview"),
        run: () => phone.setState(address, true),
      }),
    );
    stopping = () => {
      removers.dispose();
    };
  };
  // Main stops the phone's listener by itself once no phone has used it for a while, or the
  // computer left its network (S9): the cue goes, the address shown goes, and the person is told.
  const stopPhoneStopped = api.onPhoneStopped(() => {
    phoneOff();
    if (phone.getState().status === "ready") phone.setState({ status: "closed" }, true);
    // Said, not logged: main stopping it isn't a failure.
    toast.error(t("preview.phone.stopped"));
  });
  /** Tells an AI app waiting for the preview's address that no open follows (logged only). */
  const cancelNext = () =>
    // silent: nobody at this computer waits for it, only an AI app, which stops by itself.
    void callMain(() => api.cancelNext(sessionId()), { context: "preview.cancel" });
  const follow = () => {
    if (following !== undefined) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let changedSince = false;
    const send = () => {
      // silent: the next change sends the site again, and nobody is waiting on this one.
      void callMain(() => api.update(sessionId(), content()), { context: "preview.update" });
      timer = setTimeout(() => {
        timer = undefined;
        sendWaiting();
      }, PREVIEW_UPDATE_MS);
    };
    /** Sends the change waiting its turn, if one is. */
    const sendWaiting = () => {
      if (!changedSince) return;
      changedSince = false;
      clearTimeout(timer);
      send();
    };
    const changed = () => {
      if (timer === undefined) send();
      else changedSince = true;
    };
    const stopSite = session.history.document.subscribe(changed);
    // Main builds only trusted code: once more is trusted, the preview builds again to show it.
    const stopTrusted = onCodeTrusted(changed);
    const stopPage = session.ui.subscribe((ui, before) => {
      if (ui.pageId === before.pageId) return;
      // The change that added the page goes first, so main knows a build with it is coming (#2881).
      sendWaiting();
      // silent: the preview stays open at the page it shows, and the person can go on.
      void callMain(() => api.show(page()), { context: "preview.show" });
    });
    following = () => {
      stopSite();
      stopTrusted();
      stopPage();
      if (timer !== undefined) clearTimeout(timer);
    };
  };

  /**
   * Saves the page shown as `kind`; both saves are off while one runs. Once a file is chosen, and
   * after the editor's one delay, a notice says how far it has come, with Cancel, which writes no
   * file (#2909); the outcome takes its place. No question about the
   * site's code first (#649): none of it runs in the window that draws the page, which loads
   * nothing but the preview's own server, and the build has only the code that's trusted.
   */
  const savePage = (kind: PageFileKind) => {
    const ids = [COMMAND_IDS.savePageImage, COMMAND_IDS.savePagePdf];
    for (const id of ids) {
      registry.update(id, availability(reason("command.savePage.saving")));
    }
    // A Desktop as wide as a very wide screen is drawn at the widest device a canvas offers.
    const width = Math.min(DEVICE_SIZE.max, Math.max(DEVICE_SIZE.min, Math.round(deps.width())));
    const { pageId } = session.ui.getState();
    // As it's sent: an image may have gone from Media by the time the build names it.
    const sent = site();
    // The notice, once there may be one: what the outcome replaces.
    let notice: string | number | undefined;
    const save = (operationId: string) =>
      // said: preview.save.drawFailed
      callMain(
        () =>
          api.savePage(
            sessionId(),
            content(),
            { page: page(), name: sent.pages[pageId]?.title ?? "", width, kind },
            operationId,
          ),
        { context: "preview.savePage" },
      );
    void followOperation<SavePageProgress, SavePageResult | undefined>({
      listen: api.onSavePageProgress,
      request: save,
      cancel: api.cancelSavePage,
      show: async (work) => {
        const { result, progress } = await runWithProgress({
          ...work,
          working: t("preview.save.working"),
          describe: saveProgressText,
          cancelLabel: t("preview.save.cancel"),
          cancelling: t("preview.save.cancelling"),
          failed: undefined,
          failureKey: "preview.savePage",
          after: LOADING_DELAY_MS,
        });
        notice = progress;
        return result;
      },
    })
      .then(({ result }) => {
        // A notice updated in place keeps what it isn't given: the progress line and Cancel go.
        const inPlace = notice === undefined ? {} : { id: notice, action: null };
        const words =
          result === undefined
            ? t("preview.save.drawFailed")
            : savedWords(result, width, kind, sent);
        if (typeof words !== "string") {
          const [message, description] = words;
          toast.success(message, { ...inPlace, description });
        } else if (words !== "") toast.error(words, { ...inPlace, description: null });
        else if (notice !== undefined) toast.dismiss(notice);
      })
      .finally(() => {
        for (const id of ids) registry.update(id, { enabled: true });
      });
  };

  const removers = disposers(
    registry.register({
      id: COMMAND_IDS.savePageImage,
      label: t("command.savePageImage"),
      menu: "file",
      run: () => savePage("png"),
    }),
    registry.register({
      id: COMMAND_IDS.savePagePdf,
      label: t("command.savePagePdf"),
      menu: "file",
      run: () => savePage("pdf"),
    }),
    registry.register({
      id: COMMAND_IDS.preview,
      label: t("command.preview"),
      menu: "file",
      run: () => {
        const failed = t("preview.failed");
        afterCode(
          failed,
          () => {
            follow();
            const shown = session.ui.getState().pageId;
            void callMain(() => api.open(sessionId(), content(), page()), {
              context: "preview.open",
              failed,
            }).then((opened) => {
              // A failed call has been said; an AI app waiting for the address hears none follows.
              if (opened === undefined) {
                cancelNext();
                return;
              }
              if (opened !== "opened") {
                toast.error(failed);
                return;
              }
              // The browser may open behind the window: the app says it did (#1009), and what the
              // page leaves out, which the preview doesn't show (#1512).
              const leftOut = leftOutOf(shown);
              if (leftOut === undefined) tell(t("preview.opened"));
              else tell(t("preview.opened"), leftOut);
            });
            // Declined: no open follows, and an AI app waiting for its address hears so at once.
          },
          cancelNext,
        );
      },
    }),
    registry.register({
      id: COMMAND_IDS.previewOnPhone,
      label: t("command.previewOnPhone"),
      menu: "file",
      run: () =>
        afterCode(t("preview.phone.failed"), () => {
          follow();
          phoneRuns.end();
          const set = phoneRuns.setter();
          const run = ++latestRun;
          set.replace({ status: "starting" });
          // said: preview.phone.failed (in the phone's dialog)
          void callMain(() => api.phone(sessionId(), content(), page()), {
            context: "preview.phone",
          }).then((address) => {
            if (address === undefined) {
              set.replace({ status: "failed" });
              return;
            }
            // A phone can open it now, dialog open or not: the title bar says so until it stops.
            if (address.status === "ready" && run === latestRun) phoneOn(address);
            // Closed while it started, or run again: what it answered shows in no other opening.
            set.replace(address);
          });
        }),
    }),
  );
  return () => {
    removers.dispose();
    stopEndingRuns();
    phoneRuns.end();
    latestRun += 1;
    stopPhoneStopped();
    phoneOff();
    following?.();
    following = undefined;
  };
}
