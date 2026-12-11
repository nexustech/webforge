import type { IpcMain } from "electron";
import { assistantChannels } from "../shared/ipc/assistant.js";
import type { ImplOf } from "../shared/ipc-api.js";
import { registerDomain } from "./ipc.js";
import { recordUsage } from "./usage.js";

/**
 * What main does for the `assistant` domain (ADR 0026 §7): a handler for each of the panel's calls,
 * which may answer nothing where the call answers `null`.
 */
export type AssistantService = ImplOf<typeof assistantChannels>;

/** Registers the `assistant` IPC calls (6.9a, ADR 0026 §7), each answered by `service`. */
export function registerAssistantHandlers(
  ipc: Pick<IpcMain, "handle">,
  isTrustedSender: (senderUrl: string) => boolean,
  service: AssistantService,
): void {
  registerDomain(ipc, isTrustedSender, assistantChannels, {
    status: () => service.status(),
    setEnabled: (enabled, version) => service.setEnabled(enabled, version),
    update: (settings) => service.update(settings),
    signIn: (mode) => service.signIn(mode),
    finishSignIn: (code) => service.finishSignIn(code),
    cancelSignIn: async () => {
      await service.cancelSignIn();
    },
    setKey: (key) => service.setKey(key),
    models: () => service.models(),
    siteConsent: (session) => service.siteConsent(session),
    setSiteConsent: async (session, allowed) => {
      await service.setSiteConsent(session, allowed);
    },
    send: async (session, text, context) => {
      const result = await service.send(session, text, context);
      // A question asked, and whether it went or why not, in the usage summary (5.40): never its
      // words.
      recordUsage({ kind: "assistant", outcome: result.status });
      return result;
    },
    draft: (session, request) => service.draft(session, request),
    stop: async (replyId) => {
      await service.stop(replyId);
    },
    newConversation: async (session) => {
      await service.newConversation(session);
    },
    conversation: (session) => service.conversation(session),
    applyHeld: (session, replyId) => service.applyHeld(session, replyId),
    discardHeld: async (session, replyId) => {
      await service.discardHeld(session, replyId);
    },
    answer: (session, replyId, callId, answer) => service.answer(session, replyId, callId, answer),
    openLink: (session, replyId, href) => service.openLink(session, replyId, href),
  });
}
