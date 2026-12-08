import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { type CallRecord, CallTally, createRecordingProxy } from "./recording-proxy.js";

/** Text that must never reach a record: a prompt's, a reply's and a tool call's. */
const SECRETS = ["The Little Kettle", "01632 960 418", "a reply about cakes", "addSection"];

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
  await Promise.all(
    servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))),
  );
});

async function listen(server: Server): Promise<string> {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** A model server that answers a chat call with `streamed`, or JSON when not asked to stream. */
async function fakeUpstream(seen: unknown[]): Promise<string> {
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
      const json = JSON.parse(body) as { stream?: boolean };
      seen.push({ ...json, authorization: request.headers.authorization });
      if (json.stream) {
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

const chat = (proxy: string, stream: boolean) =>
  fetch(`${proxy}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: "qwen3-8b",
      stream,
      max_tokens: 4096,
      messages: [{ role: "user", content: "The Little Kettle, 01632 960 418" }],
    }),
  });

/** Waits for the proxy to record, which it does once the answer has ended. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("createRecordingProxy", () => {
  it("passes a streamed answer through unchanged and records its numbers", async () => {
    const records: CallRecord[] = [];
    const upstream = await fakeUpstream([]);
    const proxy = await listen(
      createRecordingProxy({ upstream, record: (call) => records.push(call) }),
    );

    const answer = await chat(proxy, true);
    expect(await answer.text()).toBe(streamed);
    await settled();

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
      }),
    ]);
  });

  it("records an answer that isn't streamed, and a call cut at its max_tokens", async () => {
    const records: CallRecord[] = [];
    const proxy = await listen(
      createRecordingProxy({ upstream: await fakeUpstream([]), record: (c) => records.push(c) }),
    );
    await (await chat(proxy, false)).text();
    await settled();
    expect(records[0]).toMatchObject({
      stream: false,
      finishReason: "length",
      completionTokens: 4096,
      toolCalls: 1,
      largestToolArgsChars: '{"a":"addSection"}'.length,
    });
  });

  it("keeps no prompt, reply or tool call text in what it records", async () => {
    const records: CallRecord[] = [];
    const proxy = await listen(
      createRecordingProxy({ upstream: await fakeUpstream([]), record: (c) => records.push(c) }),
    );
    await (await chat(proxy, true)).text();
    await (await chat(proxy, false)).text();
    await settled();
    const written = JSON.stringify(records);
    expect(records).toHaveLength(2);
    for (const secret of SECRETS) expect(written).not.toContain(secret);
  });

  it("adds its headers and asks for the cost, and refuses calls once the cap is reached", async () => {
    const records: CallRecord[] = [];
    const seen: unknown[] = [];
    const proxy = await listen(
      createRecordingProxy({
        upstream: await fakeUpstream(seen),
        headers: { authorization: "Bearer test-key" },
        askCost: true,
        costCapUsd: 0.2,
        record: (c) => records.push(c),
      }),
    );
    await (await chat(proxy, true)).text();
    await settled();
    const refused = await chat(proxy, true);
    expect(refused.status).toBe(402);
    await settled();

    expect(seen).toEqual([
      expect.objectContaining({ usage: { include: true }, authorization: "Bearer test-key" }),
    ]);
    expect(records.map((record) => record.refused)).toEqual([null, "cost-cap"]);
    expect(JSON.stringify(records)).not.toContain("test-key");
  });

  it("passes other requests through without recording them", async () => {
    const records: CallRecord[] = [];
    const proxy = await listen(
      createRecordingProxy({ upstream: await fakeUpstream([]), record: (c) => records.push(c) }),
    );
    const models = await fetch(`${proxy}/v1/models`);
    expect(await models.json()).toEqual({ data: [{ id: "qwen3-8b" }] });
    await settled();
    expect(records).toEqual([]);
  });

  it("forwards nothing but chat calls and the list of models", async () => {
    const seen: unknown[] = [];
    const proxy = await listen(
      createRecordingProxy({ upstream: await fakeUpstream(seen), record: () => undefined }),
    );
    const other = await fetch(`${proxy}/v1/files`, { method: "POST", body: "{}" });
    expect(other.status).toBe(404);
    expect(seen).toEqual([]);
  });

  it("answers 502 when the model server can't be reached", async () => {
    const records: CallRecord[] = [];
    const proxy = await listen(
      createRecordingProxy({ upstream: "http://127.0.0.1:9/v1", record: (c) => records.push(c) }),
    );
    expect((await chat(proxy, true)).status).toBe(502);
    expect(records).toEqual([]);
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
