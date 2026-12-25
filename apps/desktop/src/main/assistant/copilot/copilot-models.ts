import { z } from "zod";
import type { AssistantModel } from "../../../shared/ipc/assistant.js";
import { log } from "../../log.js";
import { type ModelList, unpriced } from "../models.js";
import { type CopilotRuntime, within } from "./runtime.js";
import { errorOf, type TokenSource } from "./token-source.js";

/** How long GitHub's list may take. */
const LIST_MS = 30_000;

/** The most models the panel takes. */
const MODELS_MAX = 1000;

/** What's read of a model: its price and what a plan includes are left where they are. */
const modelSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().min(1).max(200),
  vendor: z.string().min(1).max(200).optional(),
  policy: z.object({ state: z.string() }).optional(),
  capabilities: z.object({ supports: z.object({ toolCalls: z.boolean().optional() }).optional() }),
});

/** The models in `listed` the assistant can use: one a policy turns off, or without tools, isn't. */
function usable(listed: readonly unknown[]): AssistantModel[] {
  return listed.flatMap((each) => {
    const { data } = modelSchema.safeParse(each);
    if (data === undefined || data.policy?.state === "disabled") return [];
    if (data.capabilities.supports?.toolCalls === false) return [];
    return [unpriced({ id: data.id, name: data.name, maker: data.vendor ?? null })];
  });
}

/**
 * The models the person's Copilot subscription lists (6.37c). The token goes as this one call's
 * parameter. A failure is looked into by asking GitHub, never by its message, which may hold what
 * the runtime last wrote.
 */
export async function copilotModels(
  hold: CopilotRuntime["hold"],
  tokens: TokenSource,
): Promise<ModelList> {
  // Asked before the runtime is started, which signed out or offline would be for nothing.
  const first = await tokens.token();
  if (first.status !== "ok") return { status: errorOf(first.status) };
  const held = await hold();
  if (held.status === "stopped") return { status: "not-signed-in" };
  if (held.status !== "held") return { status: "failed" };
  try {
    // And again: a sign-out or a turn-off may have come as it started.
    const now = await tokens.token();
    if (now.status !== "ok") return { status: errorOf(now.status) };
    try {
      const { models } = await within(
        LIST_MS,
        held.client.rpc.models.list({ gitHubToken: now.token }),
      );
      return { status: "ok", models: usable(models).slice(0, MODELS_MAX) };
    } catch {
      log.error("Webforge could not list Copilot's models", { code: "copilot-models" });
      return { status: errorOf(await tokens.refused(now.token, "other")) };
    }
  } finally {
    held.release();
  }
}
