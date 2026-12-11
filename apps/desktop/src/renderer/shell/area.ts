import { createElement } from "react";
import type { Area, WindowContext } from "../editor/areas.js";
import { disposers } from "../editor/disposers.js";
import { provide } from "../editor/services.js";
import { CanvasView, SiteWide } from "../editor/window-services.js";
import { createCanvasView } from "./canvas-view.js";
import {
  createSiteWideConfirm,
  pauseCommandsWhileAsking,
  SiteWideConfirmDialog,
} from "./confirm-site-wide.js";
import { registerRegionCommands } from "./regions.js";
import {
  registerInterfaceZoomCommands,
  registerViewCommands,
  registerViewOptionCommands,
} from "./view-commands.js";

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
 * (#2006). Closing its error's message answers no.
 */
export const siteWideArea: Area<WindowContext> = {
  id: "siteWide",
  provides: [provide(SiteWide, () => createSiteWideConfirm())],
  register: ({ commands, windowDialogs, use }) => {
    const confirm = use(SiteWide);
    const SiteWideQuestion = () => createElement(SiteWideConfirmDialog, { confirm });
    return disposers(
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
