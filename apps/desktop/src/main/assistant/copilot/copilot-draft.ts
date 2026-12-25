import type { DraftRequest } from "../../../shared/ipc/assistant.js";
import { DRAFT_TIMEOUT_MS } from "../assistant-engine.js";
import { draftChat } from "../drafts.js";
import type { DraftAnswer } from "../reply-target.js";
import type { CopilotUse } from "./begin.js";
import { exchange } from "./exchange.js";

/**
 * One draft through Copilot (6.37c): the two texts a draft has over HTTP, no tools, and the time a
 * draft from a server on the internet has. Never throws.
 */
export async function copilotDraft(
  copilot: CopilotUse,
  model: string,
  request: DraftRequest,
  cancel: AbortSignal,
): Promise<DraftAnswer> {
  const late = new AbortController();
  const timer = setTimeout(() => late.abort(), DRAFT_TIMEOUT_MS);
  const signal = AbortSignal.any([cancel, late.signal]);
  const { messages } = draftChat(request, model, signal);
  const textOf = (role: string) => messages.find((each) => each.role === role)?.content ?? "";
  let text = "";
  try {
    const ended = await exchange(copilot, {
      model,
      system: textOf("system"),
      message: textOf("user"),
      tools: [],
      call: async () => "",
      signal,
      onEvent: (event) => {
        if (event.type === "assistant.turn_start") text = "";
        if (event.type === "assistant.message_delta") text += event.data.deltaContent;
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
  } finally {
    clearTimeout(timer);
  }
}
