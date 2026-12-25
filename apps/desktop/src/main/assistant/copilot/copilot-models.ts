import { z } from "zod";
import {
  type AssistantModel,
  assistantModelSchema,
  MODELS_MAX,
} from "../../../shared/ipc/assistant.js";
import { inTime } from "../../in-time.js";
import { log } from "../../log.js";
import { type ModelList, unpriced } from "../models.js";
import { begin, type CopilotUse } from "./begin.js";
import { errorOf } from "./token-source.js";

/** How long GitHub's list may take. */
const LIST_MS = 30_000;

/** What the window's list holds of a model's names. */
const names = assistantModelSchema.shape;

/** What's read of a model: its price and what a plan includes are left where they are. */
const modelSchema = z.object({
  id: names.id,
  name: names.name,
  // One the window's list can't hold is left out, not the model with it.
  vendor: names.maker.catch(null),
  policy: z.object({ state: z.string() }).optional(),
  capabilities: z.object({ supports: z.object({ toolCalls: z.boolean().optional() }).optional() }),
});

/** The models in `listed` the assistant can use: one a policy turns off, or without tools, isn't. */
function usable(listed: readonly unknown[]): AssistantModel[] {
  return listed.flatMap((each) => {
    const { data } = modelSchema.safeParse(each);
    if (data === undefined || data.policy?.state === "disabled") return [];
    if (data.capabilities.supports?.toolCalls === false) return [];
    return [unpriced({ id: data.id, name: data.name, maker: data.vendor })];
  });
}

/**
 * The models the person's Copilot subscription lists (6.37c). The token goes as this one call's
 * parameter. A failure is looked into by asking GitHub, never by its message, which may hold what
 * the runtime last wrote.
 */
export async function copilotModels(copilot: CopilotUse): Promise<ModelList> {
  const begun = await begin(copilot);
  if (begun.status !== "held") return begun;
  const { held, token } = begun;
  try {
    const { models } = await inTime(LIST_MS, held.client.rpc.models.list({ gitHubToken: token }));
    return { status: "ok", models: usable(models).slice(0, MODELS_MAX) };
  } catch {
    log.error("Webforge could not list Copilot's models", { code: "copilot-models" });
    return { status: errorOf(await copilot.tokens.refused(token, "other")) };
  } finally {
    held.release();
  }
}
