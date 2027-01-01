import { createCommandApi } from "@webforge/commands";
import { toast } from "@webforge/editor-ui";
import { createElement } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { mediaImageUrl } from "../../shared/ipc/media.js";
import { setUnasked } from "../ai-apps/index.js";
import type { Area, WindowContext } from "../editor/areas.js";
import { textSessionOpen } from "../editor/editor-session.js";
import { linksLeftBy } from "../editor/lost-links-notice.js";
import {
  OnNetlify,
  OwnDrawings,
  PublishedYear,
  SiteCheckIgnored,
  SiteWide,
  TrustedCode,
  VersionHistory,
} from "../editor/window-services.js";
import { addMedia, chooseAndImport, importNotices } from "../media/index.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { siteSession } from "../storage/index.js";
import { readPixels } from "../theme/index.js";
import { createAppTools, openPreviewFor } from "./app-tools.js";
import { componentChecker } from "./check-component.js";
import { answerRequest, commandHost } from "./command-host.js";
import { MediaRequestDialog } from "./MediaRequestDialog.js";
import { createMediaRequests, type MediaAsk } from "./media-request.js";
import { createStages } from "./stages.js";
import { registerWhileAway } from "./while-away-area.js";
import { answerWindowTool, type WindowToolHandlers } from "./window-tools.js";

/** The question an AI app's `requestMedia` shows, and who waits for its answer. */
type Asking = { readonly asked: MediaAsk; readonly answer: (addFiles: boolean) => void } | null;

/**
 * AI apps' requests (F-AI-1, 4.8): while a site is open in the window, main forwards each tool
 * call here and the command layer answers it, every change one labelled undo step. Run Site Check
 * and Open Preview the window answers itself (4.9, `WINDOW_TOOLS`), and `requestMedia`, which asks
 * the person for pictures or files (4.12b), with `mediaStatus` for one still being answered.
 */
export const aiRequestsArea: Area<WindowContext> = {
  id: "aiRequests",
  uses: [
    OwnDrawings,
    PublishedYear,
    OnNetlify,
    TrustedCode,
    SiteCheckIgnored,
    VersionHistory,
    SiteWide,
  ],
  register: ({ api, session, preferences, commands, windowDialogs, use }) => {
    const siteWide = use(SiteWide);
    // What a build leaves out is what the panel and a publish say it is (#2163).
    const drawings = use(OwnDrawings);
    const publishedYear = use(PublishedYear);
    const onNetlify = use(OnNetlify);
    const codeTrust = use(TrustedCode);
    const siteCheckIgnored = use(SiteCheckIgnored);
    const versionHistory = use(VersionHistory);
    // What an app working without asking changed while the person was away (5.36, UA-3).
    const whileAway = registerWhileAway({
      windowDialogs,
      session,
      listVersions: () => api.versions.list(siteSession()),
      restore: (version) => versionHistory.actions.restore(version),
      notify: (message) => toast.error(message),
      present: () => document.hasFocus(),
      onReturn: (listener) => {
        window.addEventListener("focus", listener);
        return () => window.removeEventListener("focus", listener);
      },
    });
    // A page an AI app renames keeps its old address once the site has been published (#925), as
    // the Pages panel's rename does: the same record of the last publish.
    const host = commandHost(session, preferences, siteWide, {
      published: () => publishedYear.getState() !== undefined,
      checkComponent: componentChecker(api.components, siteSession),
      linksLeft: linksLeftBy(drawings),
    });
    const commandApi = createCommandApi(host);
    // The assistant's held changes (6.9e): a draft of the site, never the site itself.
    const stages = createStages(host);
    const appTools = createAppTools({
      // A held reply's check reads its draft (5.18): what its changes would leave.
      site: (stage) =>
        (stage === undefined ? undefined : stages.site(stage)) ??
        session.history.document.getState(),
      drawings,
      allowListConfirmed: () => codeTrust.allowListConfirmed.getState(),
      onNetlify: () => onNetlify.getState(),
      ignored: () => [...siteCheckIgnored.now.getState()],
      // Asked for before the command runs, so the open it starts is the one told (#1255).
      openPreview: () =>
        openPreviewFor({
          next: () => api.preview.nextOpened(siteSession()),
          run: () => commands.run(COMMAND_IDS.preview),
          cancel: () => api.preview.cancelNext(siteSession()),
        }),
      // A small copy, as Theme Studio's palette from an image reads (#1373).
      readPixels: (item) => readPixels(mediaImageUrl(item, "thumbnail")),
    });

    // The last question stays shown while the dialog fades out.
    const asking = createStore<{ readonly current: Asking; readonly last: MediaAsk | null }>(
      () => ({
        current: null,
        last: null,
      }),
    );
    const mediaRequests = createMediaRequests({
      ask: (asked, signal) =>
        new Promise<boolean>((resolve) => {
          const answer = (addFiles: boolean) => {
            if (asking.getState().current?.answer !== answer) return;
            asking.setState({ current: null });
            resolve(addFiles);
          };
          asking.setState({ current: { asked, answer }, last: asked });
          // Unanswered for a minute: the question closes, and nothing is added.
          signal.addEventListener("abort", () => answer(false), { once: true });
        }),
      // Stopped partway, what came in is still added, as in Media.
      choose: () =>
        chooseAndImport(api.media, importNotices(api.help), { files: "several", kind: "any" }),
      add: (items) => addMedia(session, items),
      busy: () => textSessionOpen(session.history) || session.held() || siteWide.busy(),
    });
    function MediaRequest() {
      const { current, last } = useStore(asking);
      return createElement(MediaRequestDialog, {
        open: current !== null,
        asked: last,
        onAnswer: (addFiles) => current?.answer(addFiles),
      });
    }
    const removeDialog = windowDialogs.register({
      id: "aiMediaRequest",
      component: MediaRequest,
      // As its Not Now: nothing is added.
      close: () => asking.getState().current?.answer(false),
    });
    const windowTools: WindowToolHandlers = {
      ...appTools,
      requestMedia: mediaRequests.requestMedia,
      mediaStatus: mediaRequests.mediaStatus,
      componentGuide: async () => {
        const { componentGuide } = await import("./component-tools.js");
        return { status: "done", data: componentGuide };
      },
    };

    // For the opening of the site this page was loaded for (#663).
    const stopAnswering = api.ai.onRequest(siteSession(), async (request, onCancel, asking) => {
      // Main's cancel (the assistant's Stop) closes a question the command waits on.
      const cancel = new AbortController();
      onCancel(() => cancel.abort());
      // The window's own tools by their definitions (#981): Site Check reads the site itself;
      // the rest of a held reply reads and changes its draft.
      const own = answerWindowTool(windowTools, request);
      if (own !== undefined) return own;
      if (request.stage !== undefined) {
        return stages.answer({ ...request, stage: request.stage }, cancel.signal);
      }
      // A question for the person waits for its answer: main lifts its time limit (5.34). One a
      // paired app asks offers to let it work without asking on this site, as AI apps' box does,
      // until it's unticked (UA-9). One not saved says so; the change itself is allowed.
      const response = await answerRequest(
        commandApi,
        request,
        cancel.signal,
        asking,
        (id, name) => void setUnasked(api.mcp, { id, name }, true, toast.error),
      );
      whileAway.heard(request, response);
      return response;
    });
    return () => {
      stopAnswering();
      whileAway.remove();
      removeDialog();
      // A question still open closes with the site: nothing is added.
      asking.getState().current?.answer(false);
      mediaRequests.close();
    };
  },
};
