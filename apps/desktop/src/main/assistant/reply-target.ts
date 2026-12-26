import type { AssistantErrorCode, DraftRequest } from "../../shared/ipc/assistant.js";
import type { ChatEndpoint } from "./chat-client.js";
import type { ReplyOutcome, ReplyRequest } from "./reply-rules.js";

/**
 * What a provider gives a reply or a draft to run on (6.37c): its address, or an engine of its own.
 * `assistant-engine.ts` makes an engine of either.
 */

/**
 * Where a reply or a draft goes, and with which model: an endpoint that answers over HTTP, as
 * OpenAI's API does, or an engine of the provider's own (Copilot's).
 */
export type ReplyTarget =
  | { readonly status: "ok"; readonly endpoint: ChatEndpoint; readonly model: string }
  | { readonly status: "ok"; readonly engine: AssistantEngine; readonly model: string };

/** What a draft came to: the model's answer, not read yet, or why there's none. */
export type DraftAnswer =
  | { readonly status: "ok"; readonly text: string; readonly costUsd: number | null }
  | { readonly status: AssistantErrorCode };

/** What runs a reply and a draft. */
export type AssistantEngine = {
  /** Runs one reply. Never throws once its code has loaded. */
  runReply(request: ReplyRequest): Promise<ReplyOutcome>;
  /** Asks for one draft, with no tools: a draft never changes the site. */
  runDraft(
    request: DraftRequest,
    context: {
      /** The draft's Cancel. */
      readonly signal: AbortSignal;
      /** Counts what a draft cut part-way cost, in the background (#2670). */
      readonly countCutCost: (usd: number) => Promise<void>;
    },
  ): Promise<DraftAnswer>;
};
