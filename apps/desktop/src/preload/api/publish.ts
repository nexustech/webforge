import { type PublishApi, publishChannels, publishEvents } from "../../shared/ipc/publish.js";
import { type CallEntry, callsOf, type Listen } from "./call.js";

/** `window.webforge.publish`: its calls, and what main sends it. */
export const publishApi = (call: CallEntry, listen: Listen): PublishApi => ({
  ...callsOf(call, publishChannels),
  onProgress: (listener) => listen(publishEvents.progress, listener),
  onSettled: (listener) => listen(publishEvents.settled, listener),
});
