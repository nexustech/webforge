import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { createElement } from "react";
import type { Area, WindowContext } from "../editor/areas.js";
import { disposers } from "../editor/disposers.js";
import { provide } from "../editor/services.js";
import { announceSkipped } from "../editor/skipped-questions.js";
import { CanvasView, PanelControls, SiteWide } from "../editor/window-services.js";
import { createCanvasView } from "./canvas-view.js";
import {
  createSiteWideConfirm,
  pauseCommandsWhileAsking,
  SiteWideConfirmDialog,
} from "./confirm-site-wide.js";
import { createPanelControls, registerPanelCommands } from "./panel-commands.js";
import { registerReportProblem } from "./ReportProblem.js";
import { registerRegionCommands } from "./regions.js";
import {
  registerInterfaceZoomCommands,
  registerViewCommands,
  registerViewOptionCommands,
} from "./view-commands.js";
import { registerViewToggles } from "./view-toggles.js";

/**
 * View → Zoom In/Out, Actual Size, Zoom to Fit and the device views (F-ED-27, 2.20, B1), Show/Hide
 * Outlines and Element Names (#857), Zoom In, Zoom Out and Reset Interface (the whole window), and Next and Previous Part of the Window (F6, 5.5).
 */
export const viewCommandsArea: Area<WindowContext> = {
  id: "viewCommands",
  // The canvas toolbar's readout, which these commands zoom (#2006).
  provides: [provide(CanvasView, () => createCanvasView())],
  register: ({ commands, session, preferences, use }) => {
    const removeView = registerViewCommands(commands, session, use(CanvasView));
    const removeOptions = registerViewOptionCommands(commands, preferences);
    const removeInterfaceZoom = registerInterfaceZoomCommands(commands, preferences);
    const removeRegions = registerRegionCommands(commands, document);
    return disposers(removeView, removeOptions, removeInterfaceZoom, removeRegions).dispose;
  },
};

/**
 * Asking before what changes more than the page shown (D7): one question for the window, drawn
 * above any other dialog (Theme Studio asks it too, #2007), and the commands held while it's asked
 * (#2006). Closing its error's message answers no. With the person's *Ask before changes…* off
 * (#2543), a skippable question isn't asked: its change is made at once, with a notice saying what
 * the question would have, and Undo. A question's *Don't ask me again* turns it off.
 */
export const siteWideArea: Area<WindowContext> = {
  id: "siteWide",
  provides: [
    provide(SiteWide, ({ preferences }) =>
      // biome-ignore lint/plugin/no-optional-site-wide: the window's own confirmations, made once here
      createSiteWideConfirm({ askFirst: () => preferences.getState().preferences.askFirst }),
    ),
  ],
  register: ({ commands, windowDialogs, use, session, preferences }) => {
    const confirm = use(SiteWide);
    const dontAskAgain = () => {
      preferences.change({ askFirst: false });
      toast(t("confirm.askFirstOff"));
    };
    const SiteWideQuestion = () =>
      createElement(SiteWideConfirmDialog, { confirm, onDontAskAgain: dontAskAgain });
    return disposers(
      announceSkipped(confirm, session),
      pauseCommandsWhileAsking(confirm, commands),
      windowDialogs.register({
        id: "siteWide",
        component: SiteWideQuestion,
        close: () => confirm.answer(false),
        layer: "top",
      }),
    ).dispose;
  },
};

/** View's appearance, mode and level toggles (#2007), which App registered as it drew. */
export const viewTogglesArea: Area<WindowContext> = {
  id: "viewToggles",
  register: ({ commands, preferences }) => registerViewToggles(commands, preferences, window),
};

/**
 * View › Left Panels, Bottom Panel, Right Panels and Reset Panels (#2007), which ShellLayout
 * registered as it drew: they ask the layout through the controls it attaches to.
 */
export const panelCommandsArea: Area<WindowContext> = {
  id: "panelCommands",
  provides: [provide(PanelControls, () => createPanelControls())],
  register: ({ commands, use }) => registerPanelCommands(commands, use(PanelControls)),
};

/**
 * Help › Report a Problem (5.23, OL-10, #2007), which App drew and registered: the message kept in
 * the person's preferences, so only the editor's window, which has them, registers it.
 */
export const reportProblemArea: Area<WindowContext> = {
  id: "reportProblem",
  register: ({ api, commands, windowDialogs, preferences }) =>
    registerReportProblem(
      { commands, windowDialogs },
      { api: api.app, copyText: (text) => api.clipboard.copyText(text), preferences },
    ),
};
