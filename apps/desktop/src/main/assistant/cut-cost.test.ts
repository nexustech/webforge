import { describe, expect, it } from "vitest";
import { OPENROUTER_BASE_URL } from "./assistant-providers.js";
import type { ChatEndpoint, ChatResult, CutCall } from "./chat-client.js";
import { cuttingServer, GENERATION_ID, json } from "./cut-call.test-helper.js";
import { costOfCut, countCut } from "./cut-cost.js";

const PRICES = { prompt: 0.000_003, completion: 0.000_015 };
const OPENROUTER: ChatEndpoint = {
  baseUrl: OPENROUTER_BASE_URL,
  key: "sk-or-v1-test",
  openRouter: { title: "Webforge", allowRetaining: false },
  pricesUsd: PRICES,
};
/** The estimate for {@link cut}'s call: 300 characters at 3 a token, and all its 1000 tokens. */
const ESTIMATE = 100 * PRICES.prompt + 1000 * PRICES.completion;
const NO_WAIT = [0, 0, 0];

const cut = (more: Partial<CutCall> = {}): CutCall => ({
  generationId: GENERATION_ID,
  costUsd: null,
  streamed: true,
  serverEnded: false,
  promptChars: 300,
  maxTokens: 1000,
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
const unrecorded = () => json({ error: "Not found" }, 404);

/** `costOfCut` against a fake OpenRouter whose lookups `lookup` answers. */
async function costOf(
  result: Parameters<typeof costOfCut>[0],
  more: {
    readonly lookup?: (tries: number) => Response | Promise<Response>;
    readonly endpoint?: ChatEndpoint;
  } = {},
) {
  const server = cuttingServer(more.lookup === undefined ? {} : { lookup: more.lookup });
  const usd = await costOfCut(result, {
    fetchFn: server.fetchFn,
    endpoint: more.endpoint ?? OPENROUTER,
    delaysMs: NO_WAIT,
    tryMs: 50,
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
      lookup: (tries) => (tries < 3 ? unrecorded() : json({ data: { total_cost: 0.02 } })),
    });
    expect(usd).toBe(0.02);
    expect(lookups).toHaveLength(3);
    expect(lookups[0]?.url).toBe(`${OPENROUTER_BASE_URL}/generation?id=${GENERATION_ID}`);
    expect(new Headers(lookups[0]?.init.headers).get("authorization")).toBe("Bearer sk-or-v1-test");
  });

  it("estimates a cut call's cost when no record comes, from its request and all its tokens", async () => {
    const never = await costOf(aborted(), { lookup: unrecorded });
    expect(never.lookups).toHaveLength(NO_WAIT.length);
    expect(never.usd).toBeCloseTo(ESTIMATE, 12);
    // A call cut before anything was streamed was still going: it may be billed in full.
    expect((await costOf(aborted({ streamed: false }), { lookup: unrecorded })).usd).toBeCloseTo(
      ESTIMATE,
      12,
    );
    // An answer it can't read, or a refusal, as no record.
    const unreadable = await costOf(aborted(), {
      lookup: () => json({ data: { total_cost: "a lot" } }),
    });
    expect(unreadable.usd).toBeCloseTo(ESTIMATE, 12);
    const refused = await costOf(aborted(), { lookup: () => json({}, 401) });
    expect(refused.lookups).toHaveLength(1);
    expect(refused.usd).toBeCloseTo(ESTIMATE, 12);
    // No id to look up.
    const unnamed = await costOf(aborted({ generationId: null }));
    expect(unnamed.lookups).toEqual([]);
    expect(unnamed.usd).toBeCloseTo(ESTIMATE, 12);
  });

  it("gives up on a try that hangs, and estimates", async () => {
    const server = cuttingServer({
      lookup: (tries) => {
        const signal = server.lookups[tries - 1]?.init.signal;
        return new Promise<Response>((_answer, refuse) => {
          signal?.addEventListener("abort", () => refuse(signal.reason), { once: true });
        });
      },
    });
    const usd = await costOfCut(aborted(), {
      fetchFn: server.fetchFn,
      endpoint: OPENROUTER,
      delaysMs: [0, 0],
      tryMs: 10,
    });
    expect(server.lookups).toHaveLength(2);
    expect(usd).toBeCloseTo(ESTIMATE, 12);
  });

  it("estimates every call Webforge cut, but not one the server ended before streaming anything", async () => {
    // Webforge's own end (a stream it couldn't read or that broke off) is billed as a Cancel is.
    // A reasoning model thought for a while, then the Wi-Fi went: nothing to look it up with.
    const offline = await costOf(failed({ streamed: true }), {
      lookup: () => Promise.reject(new Error("offline")),
    });
    expect(offline.usd).toBeCloseTo(ESTIMATE, 12);
    expect((await costOf(failed({ streamed: false }), { lookup: unrecorded })).usd).toBeCloseTo(
      ESTIMATE,
      12,
    );
    // The server's own error, part-way: estimated too.
    expect((await costOf(failed({ serverEnded: true }), { lookup: unrecorded })).usd).toBeCloseTo(
      ESTIMATE,
      12,
    );
    // Its error before anything came: likely billed nothing, and no record says otherwise.
    const refusedFirst = failed({ serverEnded: true, streamed: false });
    expect((await costOf(refusedFirst, { lookup: unrecorded })).usd).toBeNull();
    // Recorded, it counts whatever it was.
    expect((await costOf(refusedFirst)).usd).toBe(0.02);
  });

  it("estimates nothing without the model's prices", async () => {
    const { pricesUsd: _none, ...unpriced } = OPENROUTER;
    expect((await costOf(aborted(), { lookup: unrecorded, endpoint: unpriced })).usd).toBeNull();
  });

  it("counts nothing from any other server, and asks it nothing", async () => {
    // A local model costs nothing; another server says nothing of cost. Neither is sent a lookup,
    // even one at OpenRouter's address: the key goes nowhere it wasn't going.
    for (const endpoint of [
      { baseUrl: "http://localhost:11434/v1", pricesUsd: PRICES },
      { baseUrl: "https://llm.example.com/v1", key: "sk-other", pricesUsd: PRICES },
      { baseUrl: OPENROUTER_BASE_URL, key: "sk-other", pricesUsd: PRICES },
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
    const options = { endpoint: OPENROUTER, delaysMs: NO_WAIT, addCost };
    await countCut(aborted(), { ...options, fetchFn: cuttingServer().fetchFn });
    await countCut(failed({ serverEnded: true, streamed: false }), {
      ...options,
      fetchFn: cuttingServer({ lookup: unrecorded }).fetchFn,
    });
    await countCut(aborted({ promptChars: 0, maxTokens: 0 }), {
      ...options,
      fetchFn: cuttingServer({ lookup: () => Promise.reject(new Error("offline")) }).fetchFn,
    });
    await countCut(aborted({ costUsd: 0.5 }), {
      ...options,
      fetchFn: cuttingServer().fetchFn,
      addCost: () => Promise.reject(new Error("disk full")),
    });
    expect(added).toEqual([0.02]);
  });
});
