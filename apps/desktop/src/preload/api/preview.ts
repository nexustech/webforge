import { type PreviewApi, previewEvents } from "../../shared/ipc/preview.js";
import type { Call, Listen } from "./call.js";

/** `window.webforge.preview`. */
export const previewApi = (call: Call, listen: Listen): PreviewApi => ({
  open: (sessionId, site, page) => call("previewOpen", sessionId, site, page),
  nextOpened: (sessionId) => call("previewNextOpened", sessionId),
  cancelNext: (sessionId) => call("previewCancelNext", sessionId),
  openVersion: (sessionId, site, page) => call("previewVersion", sessionId, site, page),
  update: (sessionId, site) => call("previewUpdate", sessionId, site),
  show: (page) => call("previewShow", page),
  phone: (sessionId, site, page) => call("previewPhone", sessionId, site, page),
  stopPhone: () => call("previewStopPhone"),
  savePage: (sessionId, site, page) => call("previewSavePage", sessionId, site, page),
  onPhoneStopped: (listener) => listen(previewEvents.phoneStopped, listener),
});
