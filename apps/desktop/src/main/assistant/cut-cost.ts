import { z } from "zod";
import type { ModelPrices } from "../../shared/ipc/assistant.js";
import { OPENROUTER_BASE_URL } from "./assistant-providers.js";
import type { ChatEndpoint, ChatRequest, ChatResult } from "./chat-client.js";

/**
 * The cost of a model call that ended part-way (#2670): by Cancel or Stop, a time limit, or a
 * failure mid-stream. The provider may have billed it all the same, and through OpenRouter one that
 * can't cancel bills the whole answer, so it's counted toward the month like any other call:
 * "counted even when the answer can't be used". A call that finished is counted by its caller,
 * from its usage; one that ended part-way only here, so none is counted twice.
 */

/** A call that ended part-way, as `streamChat` gives it. */
type CutResult = Extract<ChatResult, { status: "aborted" | "failed" }>;

/**
 * How long before each try at OpenRouter's record of the generation: it may not exist at once, and
 * OpenRouter doesn't say how soon it does.
 */
const LOOKUP_DELAYS_MS: readonly number[] = [0, 2_000, 5_000, 15_000, 40_000];

/**
 * Tokens per character in the estimate. Text runs at about 4 characters a token; 3 counts more
 * rather than less.
 */
const CHARS_PER_TOKEN = 3;

/** OpenRouter's record of a generation: only what it cost is read. */
const generationSchema = z.looseObject({
  data: z.looseObject({ total_cost: z.number().nonnegative() }),
});

export type CutCostOptions = {
  readonly fetchFn: typeof fetch;
  /** Where the call went, with the key it went with: a Turn off since doesn't stop the lookup. */
  readonly endpoint: ChatEndpoint;
  /** What was asked: the estimate's prompt and its most tokens. */
  readonly request: Pick<ChatRequest, "messages" | "tools" | "maxTokens">;
  /** The model's price per token, where known. */
  readonly prices: ModelPrices | undefined;
  /** Tests' waits between tries. */
  readonly delaysMs?: readonly number[];
};

/**
 * What a cut call cost, in US dollars, or null when nothing is known to have been billed:
 * 1. its usage, if that was streamed before the end;
 * 2. through OpenRouter, the generation's cost as OpenRouter recorded it, looked up afterwards;
 * 3. failing that, an estimate from the model's prices: the prompt, and the whole of `maxTokens`
 *    as a provider that can't cancel bills. Only for a call that was cut (it was going), or that
 *    failed after streaming something; one that failed before has likely been billed nothing.
 *
 * Any other server says nothing of cost, so nothing is counted, and no request goes to it: the key
 * goes only where it went already, decided by the provider (`endpoint.openRouter`) and never by
 * the address.
 */
export async function costOfCut(
  result: CutResult,
  options: CutCostOptions,
): Promise<number | null> {
  const { cut } = result;
  if (cut === undefined) return null;
  if (cut.costUsd !== null) return cut.costUsd;
  const { endpoint } = options;
  if (endpoint.openRouter === undefined) return null;
  if (cut.generationId !== null && endpoint.key !== undefined) {
    const recorded = await generationCost(
      options.fetchFn,
      cut.generationId,
      endpoint.key,
      options.delaysMs ?? LOOKUP_DELAYS_MS,
    );
    if (recorded !== null) return recorded;
  }
  return result.status === "aborted" || cut.streamed ? estimate(options) : null;
}

/**
 * Counts a cut call's cost toward the month, in the background: Cancel and Stop never wait for it,
 * and a draft's lock is free before it ends. Its timers don't keep the app open, so a quit during
 * the lookup loses that one call's cost. The cost goes into the month it's counted in, so one cut
 * just before a month ends may land in the next.
 */
export async function countCut(
  result: CutResult,
  options: CutCostOptions & { readonly addCost: (usd: number) => Promise<unknown> },
): Promise<void> {
  try {
    const usd = await costOfCut(result, options);
    if (usd !== null && usd > 0) await options.addCost(usd);
  } catch {
    // Nothing logged: the lookup's address names the generation, and its answer is the person's.
  }
}

/** OpenRouter's recorded cost of `id`, trying again while there's no record yet; null if none. */
async function generationCost(
  fetchFn: typeof fetch,
  id: string,
  key: string,
  delaysMs: readonly number[],
): Promise<number | null> {
  for (const delay of delaysMs) {
    if (delay > 0) await wait(delay);
    let response: Response;
    try {
      response = await fetchFn(`${OPENROUTER_BASE_URL}/generation?id=${encodeURIComponent(id)}`, {
        headers: { authorization: `Bearer ${key}`, accept: "application/json" },
      });
    } catch {
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      // Not recorded yet, or busy: tried again. Anything else won't change.
      if (response.status === 404 || response.status === 429 || response.status >= 500) continue;
      return null;
    }
    try {
      const recorded = generationSchema.safeParse(await response.json());
      return recorded.success ? recorded.data.data.total_cost : null;
    } catch {
      return null;
    }
  }
  return null;
}

/** The estimate (see {@link costOfCut}); null without the model's prices. */
function estimate({ request, prices }: CutCostOptions): number | null {
  if (prices === undefined) return null;
  const promptChars =
    JSON.stringify(request.messages).length +
    (request.tools === undefined ? 0 : JSON.stringify(request.tools).length);
  return (
    Math.ceil(promptChars / CHARS_PER_TOKEN) * prices.prompt + request.maxTokens * prices.completion
  );
}

/** `ms` that doesn't keep the app open. */
function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms).unref());
}
