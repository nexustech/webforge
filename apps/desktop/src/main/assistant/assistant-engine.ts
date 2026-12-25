import type { AssistantErrorCode, DraftRequest } from "../../shared/ipc/assistant.js";
import { type ChatEndpoint, IDLE_MS, streamChatWithin } from "./chat-client.js";
import { countCut } from "./cut-cost.js";
import type { ReplyOutcome, ReplyRequest } from "./reply-rules.js";

/**
 * How a provider runs the assistant's work (6.37a, ADR 0030): a reply, with its rules from
 * `reply-rules.ts`, and a draft. `assistant-replies.ts` asks {@link engineOf} for the one its
 * target needs, and never how it works.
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

/**
 * How long a draft from a server on the internet may take in all. One on this computer or the local
 * network has no such limit (#2660): it has its endpoint's `firstChunkMs` to start, then the stall
 * rule, as a reply has; a long draft from a slow model can take many minutes, and Cancel ends it.
 */
export const DRAFT_TIMEOUT_MS = 120_000;

/** The engine for `target`. */
export const engineOf = (target: ReplyTarget, fetchFn: typeof fetch): AssistantEngine =>
  "engine" in target ? target.engine : httpEngine(target.endpoint, target.model, fetchFn);

/**
 * Replies and drafts from an OpenAI-compatible endpoint. The code of each is loaded when first
 * used, never at start-up (#892): it brings the commands package, and the site components with it.
 */
const httpEngine = (
  endpoint: ChatEndpoint,
  model: string,
  fetchFn: typeof fetch,
): AssistantEngine => ({
  runReply: async (request) => {
    const { runReply } = await import("./assistant-loop.js");
    return runReply({ ...request, fetchFn, endpoint, model });
  },
  runDraft: async (request, { signal, countCutCost }) => {
    const { draftChat } = await import("./drafts.js");
    const result = await streamChatWithin(
      fetchFn,
      endpoint,
      draftChat(request, model, signal),
      () => undefined,
      endpoint.firstChunkMs === undefined ? { totalMs: DRAFT_TIMEOUT_MS } : { idleMs: IDLE_MS },
    );
    if (result.status === "done") {
      return { status: "ok", text: result.text, costUsd: result.usage.costUsd };
    }
    // Cut part-way, it may be billed all the same: counted in the background (#2670).
    void countCut(result, { fetchFn, endpoint, addCost: countCutCost });
    // A limit, or Cancel, whose draft the renderer has already let go: as a server that didn't
    // answer.
    return { status: result.status === "aborted" ? "offline" : result.error };
  },
});
