import { type UpdatesApi, updatesChannels, updatesEvents } from "../../shared/ipc/updates.js";
import { type CallEntry, callsOf, type Listen } from "./call.js";

/** `window.webforge.updates`: its calls, and the status main sends as it changes. */
export const updatesApi = (call: CallEntry, listen: Listen): UpdatesApi => ({
  ...callsOf(call, updatesChannels),
  onStatus: (listener) => listen(updatesEvents.status, listener),
});
