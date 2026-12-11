import { type VersionsApi, versionsChannels, versionsEvents } from "../../shared/ipc/versions.js";
import { type CallEntry, callsOf, type Listen } from "./call.js";

/** `window.webforge.versions`: its calls, and what main sends it. */
export const versionsApi = (call: CallEntry, listen: Listen): VersionsApi => ({
  ...callsOf(call, versionsChannels),
  onSaved: (listener) => listen(versionsEvents.saved, listener),
});
