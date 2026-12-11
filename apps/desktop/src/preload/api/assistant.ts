import {
  type AssistantApi,
  assistantChannels,
  assistantEvents,
} from "../../shared/ipc/assistant.js";
import { type CallEntry, callsOf, type Listen } from "./call.js";

/** `window.webforge.assistant`: its calls, and what main sends it. */
export const assistantApi = (call: CallEntry, listen: Listen): AssistantApi => ({
  ...callsOf(call, assistantChannels),
  onEvent: (listener) => listen(assistantEvents.event, listener),
});
