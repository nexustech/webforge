import { type HelpWindowApi, helpEvents, helpWindowChannels } from "../../shared/ipc/help.js";
import { type CallEntry, callsOf, type Listen } from "./call.js";

/**
 * `window.webforgeHelp`, the Help window's whole API (5.4b): a page on the web opened in the
 * browser, and the pages and look main tells it to show. Nothing else of main's reaches it. The
 * editor's `window.webforge.help` is built from `helpChannels` alone (`preload/api.ts`).
 */
export const helpWindowApi = (call: CallEntry, listen: Listen): HelpWindowApi => ({
  ...callsOf(call, helpWindowChannels),
  onShow: (show) => listen(helpEvents.show, show),
  onTheme: (apply) => listen(helpEvents.theme, apply),
});
