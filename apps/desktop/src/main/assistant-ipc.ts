import { assistantChannels } from "../shared/ipc/assistant.js";
import type { ImplOf } from "../shared/ipc-api.js";
import type { CallsFeature } from "./app-feature.js";
import { registerDomain } from "./ipc.js";
import { recordUsage } from "./usage/usage.js";

/**
 * What main does for the `assistant` domain (ADR 0026 §7): a handler for each of the panel's calls,
 * which may answer nothing where the call answers `null`.
 */
export type AssistantService = ImplOf<typeof assistantChannels>;

/** What the assistant's calls work with (#2003). */
export type AssistantCallsDeps = {
  readonly service: AssistantService;
};

/** Registers the `assistant` IPC calls (6.9a, ADR 0026 §7), each answered by `service`. */
export function assistantCallsFeature(deps: AssistantCallsDeps): CallsFeature {
  return {
    register(ipc, isTrustedSender) {
      const { service } = deps;
      registerDomain(ipc, isTrustedSender, assistantChannels, {
        status: () => service.status(),
        setEnabled: (enabled, version) => service.setEnabled(enabled, version),
        deleteKeysLeft: () => service.deleteKeysLeft(),
        update: (settings) => service.update(settings),
        signIn: (mode) => service.signIn(mode),
        finishSignIn: (code) => service.finishSignIn(code),
        cancelSignIn: async () => {
          await service.cancelSignIn();
        },
        gitHubCode: () => service.gitHubCode(),
        gitHubSignedIn: () => service.gitHubSignedIn(),
        gitHubSignOut: () => service.gitHubSignOut(),
        setKey: (key) => service.setKey(key),
        models: () => service.models(),
        siteConsent: (session) => service.siteConsent(session),
        setSiteConsent: async (session, allowed) => {
          await service.setSiteConsent(session, allowed);
        },
        send: async (session, text, context) => {
          const result = await service.send(session, text, context);
          // A question asked, and whether it went or why not, in the usage summary (5.40): never
          // its words.
          recordUsage({ kind: "assistant", outcome: result.status });
          return result;
        },
        draft: (session, request, draftId) => service.draft(session, request, draftId),
        cancelDraft: async (session, draftId) => {
          await service.cancelDraft(session, draftId);
        },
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
        answer: (session, replyId, callId, answer) =>
          service.answer(session, replyId, callId, answer),
        openLink: (session, replyId, href) => service.openLink(session, replyId, href),
      });
    },
  };
}
