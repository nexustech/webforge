import { type AssistantApi, assistantEvents } from "../../shared/ipc/assistant.js";
import type { Call, Listen } from "./call.js";

/** `window.webforge.assistant` (ADR 0026 §7). */
export const assistantApi = (call: Call, listen: Listen): AssistantApi => ({
  status: () => call("assistantStatus"),
  setEnabled: (enabled, version) => call("assistantSetEnabled", enabled, version),
  update: (settings) => call("assistantUpdate", settings),
  signIn: (mode) => call("assistantSignIn", mode),
  finishSignIn: (code) => call("assistantFinishSignIn", code),
  cancelSignIn: async () => {
    await call("assistantCancelSignIn");
  },
  setKey: (key) => call("assistantSetKey", key),
  models: () => call("assistantModels"),
  siteConsent: (session) => call("assistantSiteConsent", session),
  setSiteConsent: async (session, allowed) => {
    await call("assistantSetSiteConsent", session, allowed);
  },
  send: (session, text, context) => call("assistantSend", session, text, context),
  draft: (session, request) => call("assistantDraft", session, request),
  stop: async (replyId) => {
    await call("assistantStop", replyId);
  },
  newConversation: async (session) => {
    await call("assistantNewConversation", session);
  },
  conversation: (session) => call("assistantConversation", session),
  applyHeld: (session, replyId) => call("assistantApplyHeld", session, replyId),
  discardHeld: async (session, replyId) => {
    await call("assistantDiscardHeld", session, replyId);
  },
  answer: (session, replyId, callId, answer) =>
    call("assistantAnswer", session, replyId, callId, answer),
  openLink: (session, replyId, href) => call("assistantOpenLink", session, replyId, href),
  onEvent: (listener) => listen(assistantEvents.event, listener),
});
