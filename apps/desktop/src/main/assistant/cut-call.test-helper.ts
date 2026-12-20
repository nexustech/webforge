import { vi } from "vitest";

/** OpenRouter's address, as its endpoint has it. */
export const OPENROUTER_URL = "https://openrouter.ai/api/v1";

/** The generation id the fake server gives each model call. */
export const GENERATION_ID = "gen-cut-1";

const encoded = (text: string) => new TextEncoder().encode(text);

/** A JSON answer, as OpenRouter's generation lookup gives one. */
export const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/**
 * A fake OpenRouter for model calls cut part-way (#2670): each model call streams `before`, then
 * sends nothing more until its signal ends it, as Cancel, Stop or a time limit does. `chat` may
 * answer a call instead (a call that finishes). Its generation lookups are kept, and answered by
 * `lookup`, given how many there have been.
 */
export function cuttingServer(
  options: {
    readonly before?: readonly unknown[];
    readonly lookup?: (tries: number) => Response | Promise<Response>;
    readonly chat?: (n: number, signal: AbortSignal) => Response | undefined;
  } = {},
) {
  const { before = [{ id: GENERATION_ID, choices: [{ delta: { content: "We bake" } }] }] } =
    options;
  const chats: AbortSignal[] = [];
  const lookups: { readonly url: string; readonly init: RequestInit }[] = [];
  const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const address = String(url);
    if (address.includes("/generation?")) {
      lookups.push({ url: address, init: init ?? {} });
      return (
        options.lookup?.(lookups.length) ?? json({ data: { id: GENERATION_ID, total_cost: 0.02 } })
      );
    }
    const signal = init?.signal ?? new AbortController().signal;
    chats.push(signal);
    if (signal.aborted) throw signal.reason;
    const answer = options.chat?.(chats.length, signal);
    if (answer !== undefined) return answer;
    return new Response(
      new ReadableStream({
        start: (controller) => {
          signal.addEventListener("abort", () => controller.error(signal.reason), { once: true });
          for (const event of before)
            controller.enqueue(encoded(`data: ${JSON.stringify(event)}\n\n`));
        },
      }),
      { headers: { "x-generation-id": GENERATION_ID } },
    );
  }) as unknown as typeof fetch;
  return { fetchFn, chats, lookups };
}
