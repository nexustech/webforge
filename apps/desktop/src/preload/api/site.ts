import { type SiteApi, siteChannels, siteEvents } from "../../shared/ipc/site.js";
import { type CallEntry, callsOf, type Listen } from "./call.js";

/** `window.webforge.site`: its calls, and what main sends it. */
export const siteApi = (call: CallEntry, listen: Listen): SiteApi => ({
  ...callsOf(call, siteChannels),
  onExportProgress: (listener) => listen(siteEvents.exportProgress, listener),
});
