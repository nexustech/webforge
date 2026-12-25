import type { AssistantErrorCode } from "../../../shared/ipc/assistant.js";
import type { CopilotRuntime, RuntimeHold } from "./runtime.js";
import { errorOf, type TokenSource } from "./token-source.js";

/** What a model list, a reply and a draft each need of Copilot. */
export type CopilotUse = {
  readonly hold: CopilotRuntime["hold"];
  readonly tokens: TokenSource;
};

/**
 * Holds the runtime, with a token to use: a call that's signed out, offline or without the consent
 * ends with its own error, and starts nothing.
 */
export async function begin({
  hold,
  tokens,
}: CopilotUse): Promise<
  | { readonly status: "held"; readonly held: RuntimeHold; readonly token: string }
  | { readonly status: AssistantErrorCode }
> {
  const first = await tokens.token();
  if (first.status !== "ok") return { status: errorOf(first.status) };
  const held = await hold();
  if (held.status === "stopped") return { status: "not-signed-in" };
  if (held.status !== "held") return { status: "failed" };
  // And again: a sign-out or a turn-off may have come as it started.
  const now = await tokens.token().catch((error: unknown) => {
    held.release();
    throw error;
  });
  if (now.status === "ok") return { status: "held", held, token: now.token };
  held.release();
  return { status: errorOf(now.status) };
}
