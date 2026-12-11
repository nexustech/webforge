import { type HelpApi, type HelpWindowApi, helpEvents } from "../../shared/ipc/help.js";
import type { Call, Listen } from "./call.js";

/** `window.webforge.help`, the editor window's: it opens Help. */
export const helpApi = (call: Call): HelpApi => ({
  open: (target) => call("helpOpen", target),
});

/**
 * `window.webforgeHelp`, the Help window's whole API (5.4b): a page on the web opened in the
 * browser, and the pages and look main tells it to show. Nothing else of main's reaches it.
 */
export const helpWindowApi = (call: Call, listen: Listen): HelpWindowApi => ({
  openExternal: (url) => call("helpOpenExternal", url),
  onShow: (show) => listen(helpEvents.show, show),
  onTheme: (apply) => listen(helpEvents.theme, apply),
});
