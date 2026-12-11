import { type PreviewApi, previewChannels, previewEvents } from "../../shared/ipc/preview.js";
import { type CallEntry, callsOf, type Listen } from "./call.js";

/** `window.webforge.preview`: its calls, and what main sends it. */
export const previewApi = (call: CallEntry, listen: Listen): PreviewApi => ({
  ...callsOf(call, previewChannels),
  onPhoneStopped: (listener) => listen(previewEvents.phoneStopped, listener),
});
