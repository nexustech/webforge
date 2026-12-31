import type { DraftRequest } from "../../../shared/ipc/assistant.js";
import { DRAFT_TIMEOUT_MS, draftOpening } from "../drafts.js";
import type { DraftAnswer } from "../reply-target.js";
import type { CopilotUse } from "./begin.js";
import { exchange } from "./exchange.js";

/**
 * One draft through Copilot (6.37c): the texts, the limit and the time a draft from a server on the
 * internet has, and no tools. Never throws.
 */
export async function copilotDraft(
  copilot: CopilotUse,
  model: string,
  request: DraftRequest,
  signal: AbortSignal,
): Promise<DraftAnswer> {
  let text = "";
  const { maxTokens, ...opening } = draftOpening(request);
  const ended = await exchange(copilot, {
    ...opening,
    maxTokens: () => maxTokens,
    model,
    tools: [],
    call: async () => "",
    signal,
    totalMs: DRAFT_TIMEOUT_MS,
    onText: (piece) => {
      text += piece;
    },
    onEvent: ({ type }) => {
      if (type === "assistant.turn_start") text = "";
    },
  });
  switch (ended.status) {
    // One that ran on is what there is of it, as over HTTP: it's fitted to its limit.
    case "finished":
    case "too-long":
      return { status: "ok", text, costUsd: null };
    case "stopped":
      return { status: "offline" };
    case "model-call-cap":
      return { status: "provider-error" };
    case "failed":
      return { status: ended.error };
  }
}
