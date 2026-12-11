import { type UpdatesApi, updatesEvents } from "../../shared/ipc/updates.js";
import type { Call, Listen } from "./call.js";

/** `window.webforge.updates`. */
export const updatesApi = (call: Call, listen: Listen): UpdatesApi => ({
  status: () => call("updatesStatus"),
  automatic: () => call("updatesAutomatic"),
  onStatus: (listener) => listen(updatesEvents.status, listener),
});
