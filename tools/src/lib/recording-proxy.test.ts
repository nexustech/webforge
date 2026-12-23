import { createServer, request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import {
  type CallRecord,
  CallTally,
  chatBody,
  createRecordingProxy,
  forwardsClientKey,
  type ProxyOptions,
  perMillionUp,
  worstCaseUsd,
} from "./recording-proxy.js";

/** Text that must never reach a record: a prompt's, a reply's and a tool call's. */
const SECRETS = [
  "The Little Kettle",
  "01632 960 418",
  "a reply about cakes",
  "addSection",
  // A site's style brief, as outline gives it in a tool's answer (AS-1, 5.54).
  "Warm and calm, no neon",
];

const sse = (chunks: readonly unknown[]) =>
  `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")}data: [DONE]\n\n`;

const streamed = sse([
  { choices: [{ delta: { content: "a reply about cakes" } }] },
  {
    choices: [
      {
        delta: {
          tool_calls: [{ index: 0, function: { name: "plan", arguments: '{"commands":[' } }],
        },
      },
    ],
  },
  {
    choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"addSection"]}' } }] } }],
  },
  { choices: [{ delta: { tool_calls: [{ index: 1, function: { arguments: "{}" } }] } }] },
  { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
  {
    choices: [],
    usage: {
      prompt_tokens: 812,
      completion_tokens: 96,
      completion_tokens_details: { reasoning_tokens: 40 },
      cost: 0.25,
    },
  },
]);

const servers: Server[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

async function listen(server: Server): Promise<string> {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** What the fake model server saw: each chat call's body and headers, and calls given up on. */
type Seen = { calls: Record<string, unknown>[]; closedEarly: number };
const nothingSeen = (): Seen => ({ calls: [], closedEarly: 0 });

/**
 * A model server whose answer the call's `model` chooses: `stream`, `json`, `break` (half a stream,
 * then the connection cut) or `slow` (no answer, until the caller goes).
 */
async function fakeUpstream(seen: Seen = nothingSeen()): Promise<string> {
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (part: Buffer) => {
      body += part.toString("utf8");
    });
    request.on("end", () => {
      if (request.url === "/v1/models") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end('{"data":[{"id":"qwen3-8b"}]}');
        return;
      }
      const json = JSON.parse(body) as { model: string };
      seen.calls.push({ ...json, headers: request.headers });
      if (json.model === "slow") {
        response.on("close", () => {
          seen.closedEarly += 1;
        });
        response.writeHead(200, { "content-type": "text/event-stream" });
        response.write(": waiting\n\n");
        return;
      }
      if (json.model === "break") {
        response.writeHead(200, { "content-type": "text/event-stream" });
        response.write(streamed.slice(0, 120));
        setTimeout(() => response.destroy(), 10);
        return;
      }
      if (json.model === "stream") {
        response.writeHead(200, { "content-type": "text/event-stream" });
        // In two parts, split inside a line, as a network can.
        response.write(streamed.slice(0, 101));
        response.end(streamed.slice(101));
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          choices: [
            {
              finish_reason: "length",
              message: { tool_calls: [{ function: { arguments: '{"a":"addSection"}' } }] },
            },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 4096 },
        }),
      );
    });
  });
  return `${await listen(server)}/v1`;
}

type ChatOptions = {
  readonly extra?: Record<string, unknown>;
  readonly headers?: Record<string, string>;
  readonly signal?: AbortSignal;
};

const chat = (proxy: string, model: string, options: ChatOptions = {}) =>
  fetch(`${proxy}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", ...options.headers },
    body: JSON.stringify({
      model,
      stream: model !== "json",
      messages: [
        { role: "user", content: "The Little Kettle, 01632 960 418" },
        {
          role: "tool",
          tool_call_id: "outline-1",
          content: '{"styleBrief":"Warm and calm, no neon"}',
        },
      ],
      ...(options.extra ?? { max_tokens: 4096 }),
    }),
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });

/** A request sent as written, its path and headers untouched, as fetch wouldn't. */
function raw(proxy: string, method: string, path: string, headers: Record<string, string> = {}) {
  const url = new URL(proxy);
  return new Promise<number>((resolve, reject) => {
    const sent = httpRequest(
      { host: url.hostname, port: url.port, method, path, headers, setHost: !("host" in headers) },
      (answer) => {
        answer.resume();
        resolve(answer.statusCode ?? 0);
      },
    );
    sent.on("error", reject);
    sent.end(method === "POST" ? '{"model":"json"}' : undefined);
  });
}

/** Waits for the proxy to record `count` calls, which it does after the client has the answer. */
const recorded = (records: readonly CallRecord[], count: number) =>
  expect.poll(() => records).toHaveLength(count);

async function proxyFor(options: Partial<ProxyOptions> & Pick<ProxyOptions, "upstream">) {
  const records: CallRecord[] = [];
  const proxy = await listen(
    createRecordingProxy({ record: (call) => records.push(call), ...options }),
  );
  return { proxy, records };
}

describe("createRecordingProxy: what it records", () => {
  it("passes a streamed answer through unchanged and records its numbers", async () => {
    const { proxy, records } = await proxyFor({ upstream: await fakeUpstream() });
    const answer = await chat(proxy, "stream");
    expect(await answer.text()).toBe(streamed);
    await recorded(records, 1);
    expect(records).toEqual([
      expect.objectContaining({
        kind: "call",
        status: 200,
        stream: true,
        maxTokens: 4096,
        promptTokens: 812,
        completionTokens: 96,
        reasoningTokens: 40,
        finishReason: "tool_calls",
        toolCalls: 2,
        largestToolArgsChars: '{"commands":["addSection"]}'.length,
        costUsd: 0.25,
        refused: null,
        failed: false,
      }),
    ]);
  });

  it("records an answer that isn't streamed, and a call cut at its max_tokens", async () => {
    const { proxy, records } = await proxyFor({ upstream: await fakeUpstream() });
    await (await chat(proxy, "json")).text();
    await recorded(records, 1);
    expect(records[0]).toMatchObject({
      stream: false,
      finishReason: "length",
      completionTokens: 4096,
      toolCalls: 1,
      largestToolArgsChars: '{"a":"addSection"}'.length,
    });
  });

  it("keeps no prompt, reply or tool call text in what it records", async () => {
    const { proxy, records } = await proxyFor({ upstream: await fakeUpstream() });
    await (await chat(proxy, "stream")).text();
    await (await chat(proxy, "json")).text();
    await recorded(records, 2);
    const written = JSON.stringify(records);
    for (const secret of SECRETS) expect(written).not.toContain(secret);
  });

  it("records a call that fails part way, and one the server never answers, as failed", async () => {
    const { proxy, records } = await proxyFor({ upstream: await fakeUpstream() });
    await (await chat(proxy, "break")).text().catch(() => "");
    await recorded(records, 1);
    const unreachable = await proxyFor({ upstream: "http://127.0.0.1:9/v1" });
    expect((await chat(unreachable.proxy, "json")).status).toBe(502);
    await recorded(unreachable.records, 1);
    expect(records).toEqual([expect.objectContaining({ failed: true, status: 200 })]);
    expect(unreachable.records).toEqual([expect.objectContaining({ failed: true, status: 502 })]);
  });

  it("cancels its call to the server when the client gives up, and records it as failed", async () => {
    const seen = nothingSeen();
    const { proxy, records } = await proxyFor({ upstream: await fakeUpstream(seen) });
    const giveUp = new AbortController();
    const answer = await chat(proxy, "slow", { extra: {}, signal: giveUp.signal });
    expect(answer.status).toBe(200);
    giveUp.abort();
    await expect.poll(() => seen.closedEarly).toBe(1);
    await recorded(records, 1);
    expect(records).toEqual([expect.objectContaining({ failed: true })]);
  });
});

describe("createRecordingProxy: what it forwards", () => {
  it("sends every call to the model it was priced for, one answer, max_tokens its only bound", async () => {
    const seen = nothingSeen();
    const { proxy } = await proxyFor({ upstream: await fakeUpstream(seen), model: "json" });
    await (
      await chat(proxy, "pricier/model", {
        extra: {
          max_tokens: 100,
          max_completion_tokens: 50_000,
          models: ["pricier/model", "dearest/model"],
          route: "fallback",
          n: 4,
        },
      })
    ).text();
    expect(seen.calls[0]).toMatchObject({ model: "json", max_tokens: 100, n: 1 });
    expect(seen.calls[0]).not.toHaveProperty("max_completion_tokens");
    expect(seen.calls[0]).not.toHaveProperty("models");
    expect(seen.calls[0]).not.toHaveProperty("route");
  });

  it("passes the client's key to a local server when it adds none of its own", async () => {
    const seen = nothingSeen();
    const { proxy } = await proxyFor({ upstream: await fakeUpstream(seen) });
    await (await chat(proxy, "json", { headers: { authorization: "Bearer local-key" } })).text();
    expect(seen.calls[0]).toMatchObject({ headers: { authorization: "Bearer local-key" } });
  });

  it("forwards only content-type and accept of the client's headers, and adds its own", async () => {
    const seen = nothingSeen();
    const { proxy } = await proxyFor({
      upstream: await fakeUpstream(seen),
      headers: { authorization: "Bearer test-key" },
    });
    await (
      await chat(proxy, "json", {
        headers: { cookie: "session=1", authorization: "Bearer client", accept: "*/*" },
      })
    ).text();
    const headers = seen.calls[0]?.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer test-key");
    expect(headers.accept).toBe("*/*");
    expect(headers.cookie).toBeUndefined();
  });

  it("sends at most 32768 max_tokens, and that when the client names none", async () => {
    const seen = nothingSeen();
    const { proxy, records } = await proxyFor({ upstream: await fakeUpstream(seen) });
    await (await chat(proxy, "json", { extra: { max_tokens: 100_000 } })).text();
    await (await chat(proxy, "json", { extra: {} })).text();
    await recorded(records, 2);
    expect(seen.calls.map((call) => call.max_tokens)).toEqual([32768, 32768]);
    expect(records.map((record) => record.maxTokens)).toEqual([32768, 32768]);
  });

  it("forwards nothing but the two exact paths, so .. and %2e reach nothing", async () => {
    const seen = nothingSeen();
    const { proxy } = await proxyFor({ upstream: await fakeUpstream(seen) });
    for (const path of [
      "/v1/chat/completions/../../keys",
      "/v1/chat/completions/%2e%2e/%2e%2e/keys",
      "/v1/%2E%2E/keys",
      "/v1/chat/completions?x=1",
      "/v1/files",
    ]) {
      expect(await raw(proxy, "POST", path)).toBe(404);
    }
    expect(await raw(proxy, "GET", "/v1/chat/completions")).toBe(404);
    expect(seen.calls).toEqual([]);
    expect(await raw(proxy, "GET", "/v1/models")).toBe(200);
  });

  it("refuses a request for another host name, and any from a browser", async () => {
    const seen = nothingSeen();
    const { proxy } = await proxyFor({ upstream: await fakeUpstream(seen) });
    const port = new URL(proxy).port;
    const path = "/v1/chat/completions";
    expect(await raw(proxy, "POST", path, { host: `evil.example:${port}` })).toBe(403);
    expect(await raw(proxy, "POST", path, { host: "127.0.0.1" })).toBe(403);
    expect(await raw(proxy, "POST", path, { origin: "http://evil.example" })).toBe(403);
    expect(await raw(proxy, "POST", path, { host: `localhost:${port}` })).toBe(200);
    expect(seen.calls).toHaveLength(1);
  });

  it("refuses a chat call whose body isn't a JSON object", async () => {
    const { proxy } = await proxyFor({ upstream: await fakeUpstream() });
    const answer = await fetch(`${proxy}/v1/chat/completions`, { method: "POST", body: "[1]" });
    expect(answer.status).toBe(400);
  });
});

describe("createRecordingProxy: the cost cap", () => {
  const price = { promptUsdPerToken: 0, completionUsdPerToken: 0.00001, requestUsd: 0 };

  it("needs a price", () => {
    expect(() =>
      createRecordingProxy({ upstream: "http://x/v1", costCapUsd: 1, record: () => undefined }),
    ).toThrow("needs the model's price");
  });

  it("refuses before forwarding a call whose most could pass the cap, and asks for the cost", async () => {
    const seen = nothingSeen();
    const { proxy, records } = await proxyFor({
      upstream: await fakeUpstream(seen),
      askCost: true,
      costCapUsd: 0.05,
      price,
    });
    // At most 0.041: forwarded. The server says it cost 0.25, so the next is refused.
    await (await chat(proxy, "stream")).text();
    // What it cost counts once it's recorded.
    await recorded(records, 1);
    expect((await chat(proxy, "stream", { extra: { max_tokens: 10 } })).status).toBe(402);
    // 32768 tokens could cost 0.33: refused before it's sent, though nothing is spent yet.
    const fresh = await proxyFor({ upstream: await fakeUpstream(seen), costCapUsd: 0.05, price });
    expect((await chat(fresh.proxy, "stream", { extra: { max_tokens: 32768 } })).status).toBe(402);
    // A refused call is recorded before its 402 is sent, and never reaches the server.
    expect(seen.calls).toHaveLength(1);
    expect(seen.calls[0]).toMatchObject({ usage: { include: true } });
    expect(records.map((record) => record.refused)).toEqual([null, "cost-cap"]);
    expect(fresh.records.map((record) => record.refused)).toEqual(["cost-cap"]);
  });

  it("counts a call that failed at its most, as it may have been paid for", async () => {
    const { proxy, records } = await proxyFor({
      upstream: await fakeUpstream(),
      costCapUsd: 0.06,
      price,
    });
    await (await chat(proxy, "break")).text().catch(() => "");
    await recorded(records, 1);
    // 0.041 counted for the failed call; another 0.041 would pass 0.06.
    expect((await chat(proxy, "json")).status).toBe(402);
    expect(records.map((record) => [record.failed, record.refused])).toEqual([
      [true, null],
      [false, "cost-cap"],
    ]);
  });

  it("works out a call's most: its fee, a token a byte and some a message, and max_tokens", () => {
    const most = worstCaseUsd(
      { promptUsdPerToken: 0.000001, completionUsdPerToken: 0.00001, requestUsd: 0.005 },
      3000,
      2,
      1000,
    );
    // 0.005 + (3000 + 2 × 16) × 0.000001 + 1000 × 0.00001
    expect(most).toBeCloseTo(0.018032);
  });

  it("holds each call's most while it runs, so calls sent at the same time can't all pass", async () => {
    const seen = nothingSeen();
    const { proxy, records } = await proxyFor({
      upstream: await fakeUpstream(seen),
      costCapUsd: 0.05,
      price,
    });
    // Each could cost 0.041: one goes, and the other is refused while the first is held.
    const answers = await Promise.all([chat(proxy, "json"), chat(proxy, "json")]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 402]);
    await Promise.all(answers.map((answer) => answer.text()));
    await recorded(records, 2);
    expect(seen.calls).toHaveLength(1);
    expect(records.map((record) => record.refused).sort()).toEqual(["cost-cap", null]);
  });

  it("gives back what a call held beyond what it cost, so the next fits", async () => {
    const { proxy, records } = await proxyFor({
      upstream: await fakeUpstream(),
      costCapUsd: 0.05,
      price,
    });
    // json answers with no cost: it stays at its most. stream reports 0.25 itself.
    const cheap = await proxyFor({ upstream: await fakeUpstream(), costCapUsd: 0.3, price });
    await (await chat(cheap.proxy, "stream")).text();
    await recorded(cheap.records, 1);
    // 0.25 spent of 0.3: a call whose most is 0.041 fits.
    expect((await chat(cheap.proxy, "stream")).status).toBe(200);
    await (await chat(proxy, "json")).text();
    await recorded(records, 1);
    expect((await chat(proxy, "json")).status).toBe(402);
  });
});

describe("CallTally", () => {
  it("skips lines that aren't JSON and chunks of another shape", () => {
    const tally = new CallTally();
    tally.addStreamText('event: ping\ndata: not json\ndata: {"choices":"no"}\n');
    expect(tally.numbers).toEqual({
      promptTokens: null,
      completionTokens: null,
      reasoningTokens: null,
      finishReason: null,
      toolCalls: 0,
      largestToolArgsChars: 0,
      costUsd: null,
    });
  });
});

describe("chatBody", () => {
  const price = { promptUsdPerToken: 0.000003, completionUsdPerToken: 0.000015, requestUsd: 0.001 };

  it("keeps only a chat call's own fields, and drops what could raise its cost", () => {
    const body = chatBody(
      {
        model: "asked/model",
        messages: [{ role: "user", content: "hi" }],
        tools: [],
        stream: true,
        temperature: 0.2,
        plugins: [{ id: "web" }],
        web_search_options: { search_context_size: "high" },
        provider: { order: ["dearest"], zdr: false },
        transforms: ["middle-out"],
        unknown_field: 1,
      },
      4096,
      { model: "priced/model", price, askCost: true },
    );
    expect(Object.keys(body).sort()).toEqual(
      [
        "max_tokens",
        "messages",
        "model",
        "n",
        "provider",
        "stream",
        "temperature",
        "tools",
        "usage",
      ].sort(),
    );
    expect(body).toMatchObject({
      model: "priced/model",
      max_tokens: 4096,
      n: 1,
      usage: { include: true },
    });
  });

  it("tells OpenRouter the most it may charge, and to keep nothing unless the client asked", () => {
    const provider = chatBody({}, 10, { price }).provider as {
      max_price: { prompt: number; completion: number; request: number };
    };
    expect(provider).toMatchObject({ zdr: true, data_collection: "deny" });
    expect(provider.max_price.prompt).toBeCloseTo(3, 6);
    expect(provider.max_price.completion).toBeCloseTo(15, 6);
    expect(provider.max_price.request).toBe(0.001);
    expect(
      chatBody({ provider: { zdr: false, data_collection: "allow" } }, 10, { price }).provider,
    ).toMatchObject({ zdr: false, data_collection: "allow" });
  });

  it("holds a thinking budget within max_tokens, and adds no provider without a price", () => {
    const body = chatBody({ reasoning: { effort: "high", max_tokens: 50_000 } }, 4096, {});
    expect(body.reasoning).toEqual({ effort: "high", max_tokens: 4096 });
    expect(body).not.toHaveProperty("provider");
    expect(chatBody({ reasoning: "high" }, 10, {}).reasoning).toBe("high");
  });
});

describe("perMillionUp", () => {
  it("never rounds a price down, so a provider at exactly that price isn't refused", () => {
    expect(0.0000004 * 1e6).toBeLessThan(0.4);
    expect(perMillionUp(0.0000004)).toBe(0.4);
    for (const price of [0.0000004, 0.000003, 0.0000001, 0.00000015, 0]) {
      expect(perMillionUp(price)).toBeGreaterThanOrEqual(price * 1e6);
      expect(perMillionUp(price) - price * 1e6).toBeLessThan(1e-8);
    }
  });

  it("is what a call's worst case is worked out from", () => {
    const price = { promptUsdPerToken: 0, completionUsdPerToken: 0.0000004, requestUsd: 0 };
    expect(worstCaseUsd(price, 0, 0, 1_000_000)).toBeCloseTo(0.4, 12);
    expect(worstCaseUsd(price, 0, 0, 1_000_000)).toBeGreaterThanOrEqual(0.4);
  });
});

describe("forwardsClientKey", () => {
  it("lets a client's key go over https or to this computer, never in the clear over a network", () => {
    expect(forwardsClientKey("https://api.example.com/v1")).toBe(true);
    // OpenRouter gets the run's key, never a client's.
    expect(forwardsClientKey("https://openrouter.ai/api/v1")).toBe(false);
    expect(forwardsClientKey("http://127.0.0.1:1234/v1")).toBe(true);
    expect(forwardsClientKey("http://localhost:1234/v1")).toBe(true);
    expect(forwardsClientKey("http://[::1]:1234/v1")).toBe(true);
    expect(forwardsClientKey("http://192.168.1.20:1234/v1")).toBe(false);
    expect(forwardsClientKey("http://macbook.local:1234/v1")).toBe(false);
  });
});

describe("createRecordingProxy: the body it sends with a price", () => {
  it("drops plugins, search and unknown fields, and sets the price ceiling", async () => {
    const seen = nothingSeen();
    const { proxy } = await proxyFor({
      upstream: await fakeUpstream(seen),
      model: "json",
      price: { promptUsdPerToken: 0, completionUsdPerToken: 0.000001, requestUsd: 0 },
      costCapUsd: 1,
    });
    await (
      await chat(proxy, "json", {
        extra: { max_tokens: 100, plugins: [{ id: "web" }], web_search_options: {}, odd: 1 },
      })
    ).text();
    expect(seen.calls[0]).not.toHaveProperty("plugins");
    expect(seen.calls[0]).not.toHaveProperty("web_search_options");
    expect(seen.calls[0]).not.toHaveProperty("odd");
    expect(seen.calls[0]).toMatchObject({
      provider: { zdr: true, data_collection: "deny", max_price: { completion: 1 } },
    });
  });
});
