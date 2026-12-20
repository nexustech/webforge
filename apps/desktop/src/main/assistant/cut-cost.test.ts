import { describe, expect, it } from "vitest";
import type { ChatEndpoint, ChatResult, CutCall } from "./chat-client.js";
import { cuttingServer, GENERATION_ID, json, OPENROUTER_URL } from "./cut-call.test-helper.js";
import { costOfCut, countCut } from "./cut-cost.js";

const OPENROUTER: ChatEndpoint = {
  baseUrl: OPENROUTER_URL,
  key: "sk-or-v1-test",
  openRouter: { title: "Webforge", allowRetaining: false },
};
const REQUEST = {
  messages: [{ role: "user" as const, content: "x".repeat(300) }],
  maxTokens: 1000,
};
const PRICES = { prompt: 0.000_003, completion: 0.000_015 };
/** The estimate for REQUEST: its prompt at 3 characters a token, and every one of its tokens. */
const ESTIMATE =
  Math.ceil(JSON.stringify(REQUEST.messages).length / 3) * PRICES.prompt + 1000 * PRICES.completion;
const NO_WAIT = [0, 0, 0];

const cut = (more: Partial<CutCall> = {}): CutCall => ({
  generationId: GENERATION_ID,
  costUsd: null,
  streamed: true,
  ...more,
});
const aborted = (more: Partial<CutCall> = {}): Extract<ChatResult, { status: "aborted" }> => ({
  status: "aborted",
  text: "We bake",
  cut: cut(more),
});
const failed = (more: Partial<CutCall> = {}): Extract<ChatResult, { status: "failed" }> => ({
  status: "failed",
  error: "offline",
  cut: cut(more),
});

/** `costOfCut` against a fake OpenRouter whose lookups `lookup` answers. */
async function costOf(
  result: Parameters<typeof costOfCut>[0],
  more: {
    readonly lookup?: (tries: number) => Response;
    readonly endpoint?: ChatEndpoint;
    readonly prices?: typeof PRICES | undefined;
  } = {},
) {
  const server = cuttingServer(more.lookup === undefined ? {} : { lookup: more.lookup });
  const usd = await costOfCut(result, {
    fetchFn: server.fetchFn,
    endpoint: more.endpoint ?? OPENROUTER,
    request: REQUEST,
    prices: "prices" in more ? more.prices : PRICES,
    delaysMs: NO_WAIT,
  });
  return { usd, lookups: server.lookups };
}

describe("a cut model call's cost (#2670)", () => {
  it("takes the usage streamed before the cut, with no lookup", async () => {
    const { usd, lookups } = await costOf(aborted({ costUsd: 0.004 }));
    expect(usd).toBe(0.004);
    expect(lookups).toEqual([]);
  });

  it("looks up what OpenRouter billed, with its key, trying again until it's recorded", async () => {
    const { usd, lookups } = await costOf(aborted(), {
      lookup: (tries) =>
        tries < 3 ? json({ error: "Not found" }, 404) : json({ data: { total_cost: 0.02 } }),
    });
    expect(usd).toBe(0.02);
    expect(lookups).toHaveLength(3);
    expect(lookups[0]?.url).toBe(`${OPENROUTER_URL}/generation?id=${GENERATION_ID}`);
    expect(new Headers(lookups[0]?.init.headers).get("authorization")).toBe("Bearer sk-or-v1-test");
  });

  it("estimates a cut call's cost when no record comes, from its prompt and all its tokens", async () => {
    const never = await costOf(aborted(), { lookup: () => json({}, 404) });
    expect(never.lookups).toHaveLength(NO_WAIT.length);
    expect(never.usd).toBeCloseTo(ESTIMATE, 12);
    // A call cut before anything was streamed was still going: it may be billed in full.
    expect(
      (await costOf(aborted({ streamed: false }), { lookup: () => json({}, 404) })).usd,
    ).toBeCloseTo(ESTIMATE, 12);
    // An answer it can't read, or a refusal, as no record.
    expect(
      (await costOf(aborted(), { lookup: () => json({ data: { total_cost: "a lot" } }) })).usd,
    ).toBeCloseTo(ESTIMATE, 12);
    expect((await costOf(aborted(), { lookup: () => json({}, 401) })).lookups).toHaveLength(1);
    // No id to look up.
    const unnamed = await costOf(aborted({ generationId: null }));
    expect(unnamed.lookups).toEqual([]);
    expect(unnamed.usd).toBeCloseTo(ESTIMATE, 12);
  });

  it("estimates a failed call only once it had streamed something", async () => {
    const none = () => json({}, 404);
    expect((await costOf(failed(), { lookup: none })).usd).toBeCloseTo(ESTIMATE, 12);
    // An error before anything came: likely billed nothing, and no record says otherwise.
    expect((await costOf(failed({ streamed: false }), { lookup: none })).usd).toBeNull();
    // Recorded, it counts whatever it was.
    expect((await costOf(failed({ streamed: false }))).usd).toBe(0.02);
  });

  it("estimates nothing without the model's prices", async () => {
    expect(
      (await costOf(aborted(), { lookup: () => json({}, 404), prices: undefined })).usd,
    ).toBeNull();
  });

  it("counts nothing from any other server, and asks it nothing", async () => {
    // A local model costs nothing; another server says nothing of cost. Neither is sent a lookup,
    // even one at an address like OpenRouter's: the key goes nowhere it wasn't going.
    for (const endpoint of [
      { baseUrl: "http://localhost:11434/v1" },
      { baseUrl: "https://llm.example.com/v1", key: "sk-other" },
      { baseUrl: OPENROUTER_URL, key: "sk-other" },
    ]) {
      const { usd, lookups } = await costOf(aborted(), { endpoint });
      expect(usd).toBeNull();
      expect(lookups).toEqual([]);
    }
  });

  it("counts nothing for a call the server never answered", async () => {
    const { usd, lookups } = await costOf({ status: "aborted", text: "" });
    expect(usd).toBeNull();
    expect(lookups).toEqual([]);
  });

  it("adds a cost found, never a nothing, and never throws", async () => {
    const added: number[] = [];
    const addCost = async (usd: number) => {
      added.push(usd);
    };
    const options = {
      endpoint: OPENROUTER,
      request: REQUEST,
      prices: PRICES,
      delaysMs: NO_WAIT,
      addCost,
    };
    await countCut(aborted(), { ...options, fetchFn: cuttingServer().fetchFn });
    await countCut(failed({ streamed: false }), {
      ...options,
      fetchFn: cuttingServer({ lookup: () => json({}, 404) }).fetchFn,
    });
    await countCut(aborted(), {
      ...options,
      fetchFn: cuttingServer({ lookup: () => Promise.reject(new Error("offline")) }).fetchFn,
      prices: undefined,
    });
    await countCut(aborted({ costUsd: 0.5 }), {
      ...options,
      fetchFn: cuttingServer().fetchFn,
      addCost: () => Promise.reject(new Error("disk full")),
    });
    expect(added).toEqual([0.02]);
  });
});
