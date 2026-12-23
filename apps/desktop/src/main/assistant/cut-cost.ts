import { z } from "zod";
import { OPENROUTER_BASE_URL } from "./assistant-providers.js";
import type { ChatEndpoint, ChatResult, CutCall } from "./chat-client.js";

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

/** How long one try may take: one that hangs counts as failed, so the estimate still follows. */
const LOOKUP_TRY_MS = 10_000;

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
  /**
   * Where the call went, with the key it went with (a Turn off since doesn't stop the lookup) and
   * the model's prices.
   */
  readonly endpoint: ChatEndpoint;
  /** Tests' waits between tries. */
  readonly delaysMs?: readonly number[];
  /** Tests' limit on one try. */
  readonly tryMs?: number;
};

/**
 * What a cut call cost, in US dollars, or null when nothing is known to have been billed:
 * 1. its usage, if that was streamed before the end;
 * 2. through OpenRouter, the generation's cost as OpenRouter recorded it, looked up afterwards;
 * 3. failing that, an estimate from the model's prices: the prompt, and the whole of `maxTokens`
 *    as a provider that can't cancel bills. For every call Webforge cut (Stop, Cancel, a time
 *    limit, a stream it couldn't read or that broke off), which OpenRouter bills as a Cancel; not
 *    for one the server ended with an error before streaming anything.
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
    const recorded = await generationCost(options.fetchFn, cut.generationId, endpoint.key, {
      delaysMs: options.delaysMs ?? LOOKUP_DELAYS_MS,
      tryMs: options.tryMs ?? LOOKUP_TRY_MS,
    });
    if (recorded !== null) return recorded;
  }
  // A server that ended it with an error before sending anything has likely billed nothing.
  return cut.serverEnded && !cut.streamed ? null : estimate(cut, endpoint);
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
  { delaysMs, tryMs }: { readonly delaysMs: readonly number[]; readonly tryMs: number },
): Promise<number | null> {
  for (const delay of delaysMs) {
    if (delay > 0) await wait(delay);
    // Node's timeout signal doesn't keep the app open either.
    const signal = AbortSignal.timeout(tryMs);
    let response: Response;
    try {
      response = await fetchFn(`${OPENROUTER_BASE_URL}/generation?id=${encodeURIComponent(id)}`, {
        headers: { authorization: `Bearer ${key}`, accept: "application/json" },
        signal,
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
      // The body too is read within the try's time: a timed-out read throws, as no record.
      const recorded = generationSchema.safeParse(await response.json());
      return recorded.success ? recorded.data.data.total_cost : null;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * The estimate (see {@link costOfCut}), from the whole request as sent, which counts a little
 * more than its prompt; null without the model's prices.
 */
function estimate(cut: CutCall, { pricesUsd: prices }: ChatEndpoint): number | null {
  if (prices === undefined) return null;
  return (
    Math.ceil(cut.promptChars / CHARS_PER_TOKEN) * prices.prompt + cut.maxTokens * prices.completion
  );
}

/** `ms` that doesn't keep the app open. */
function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms).unref());
}
