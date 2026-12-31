import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import { afterEach, describe, expect, it } from "vitest";
import {
  MODEL_REPLY,
  type ModelServer,
  type ModelServerOptions,
  STAND_IN_MODEL,
  startModelServer,
} from "./model-server.js";

// The stand-in model the E2E suite and the Copilot runtime's guard share (#2657, 6.37c).

let server: ModelServer | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

/** Any free port: these ask with `node:http`, which refuses none. */
const listen: ModelServerOptions["listen"] = (listener, host) =>
  new Promise((resolve) => {
    listener.listen(0, host, () => resolve((listener.address() as AddressInfo).port));
  });

async function start(answers?: ModelServerOptions["answers"]): Promise<ModelServer> {
  server = await startModelServer({ listen, ...(answers === undefined ? {} : { answers }) });
  return server;
}

const ask = (url: string, body?: object) =>
  new Promise<{ status: number | undefined; body: string }>((resolve, reject) => {
    const asked = request(url, { method: body === undefined ? "GET" : "POST" }, (response) => {
      text(response).then((all) => resolve({ status: response.statusCode, body: all }), reject);
    });
    asked.on("error", reject);
    asked.end(body === undefined ? undefined : JSON.stringify(body));
  });

/** The streamed chunks in `body`, up to its end. */
const chunks = (body: string) =>
  body
    .split("\n\n")
    .map((line) => line.replace("data: ", ""))
    .filter((line) => line !== "" && line !== "[DONE]")
    .map((line) => JSON.parse(line).choices[0]);

describe("the stand-in model", () => {
  it("answers from the message asked, once a test lets it", async () => {
    const { promise, resolve } = Promise.withResolvers<void>();
    const { baseUrl, requests } = await start([
      async (body) => {
        await promise;
        return { text: `You said ${(body as { message: string }).message}` };
      },
    ]);
    let ended = false;
    const asked = ask(`${baseUrl}/chat/completions`, { message: "one" }).then((answer) => {
      ended = true;
      return answer;
    });
    await expect.poll(() => requests.length).toBe(1);
    expect(ended).toBe(false);
    resolve();
    expect(chunks((await asked).body)[0].delta.content).toBe("You said one");
  });

  it("lists one model, and answers every message with the same words", async () => {
    const { baseUrl, requests } = await start();
    expect(JSON.parse((await ask(`${baseUrl}/models`)).body)).toEqual({
      data: [{ id: STAND_IN_MODEL }],
    });
    for (const message of ["one", "two"]) {
      const { body } = await ask(`${baseUrl}/chat/completions`, { message });
      expect(body).toMatch(/data: \[DONE\]\n\n$/);
      expect(chunks(body)).toEqual([
        { index: 0, delta: { role: "assistant", content: MODEL_REPLY }, finish_reason: null },
        { index: 0, delta: {}, finish_reason: "stop" },
      ]);
    }
    expect(requests.map(({ body }) => body)).toEqual([{ message: "one" }, { message: "two" }]);
    expect((await ask(`${baseUrl}/else`)).status).toBe(404);
  });

  it("answers through the Responses API in items, each whole as it's done", async () => {
    server = await startModelServer({
      listen,
      items: [[{ thought: "Hm." }, { text: "Looking." }, { call: "page", input: { id: "a" } }]],
    });
    const events = async () =>
      (await ask(`${server?.baseUrl}/responses`, {})).body
        .split("\n\n")
        .flatMap((event) => event.split("data: ").slice(1))
        .map((data) => JSON.parse(data));
    const first = await events();
    expect(first.map(({ sequence_number }) => sequence_number)).toEqual([...first.keys()]);
    expect(first.at(-1).response.output).toMatchObject([
      { type: "reasoning", summary: [{ text: "Hm." }] },
      { type: "message", content: [{ text: "Looking." }] },
      { type: "function_call", call_id: "call-1-2", name: "page", arguments: '{"id":"a"}' },
    ]);
    expect((await events()).at(-1).response.output[0].content[0].text).toBe(MODEL_REPLY);
  });

  it("gives a test's own answers in turn, then its usual one", async () => {
    const { baseUrl } = await start([
      { text: "Looking.", calls: [{ name: "outline" }, { name: "page", input: { id: "a" } }] },
    ]);
    const first = chunks((await ask(`${baseUrl}/chat/completions`, {})).body);
    expect(first.map(({ finish_reason }) => finish_reason)).toEqual([null, null, "tool_calls"]);
    expect(
      first[1].delta.tool_calls.map((call: { id: string; function: object }) => [
        call.id,
        call.function,
      ]),
    ).toEqual([
      ["call-1-0", { name: "outline", arguments: "{}" }],
      ["call-1-1", { name: "page", arguments: '{"id":"a"}' }],
    ]);
    const next = chunks((await ask(`${baseUrl}/chat/completions`, {})).body);
    expect(next[0].delta.content).toBe(MODEL_REPLY);
  });

  it("says what an answer cost, or refuses one, when a test has it do so", async () => {
    const { baseUrl } = await start([{ text: "Hi.", costUsd: 5 }, () => ({ refused: 401 })]);
    const paid = (await ask(`${baseUrl}/chat/completions`, {})).body;
    expect(paid).toContain('"usage":{"cost":5}');
    expect((await ask(`${baseUrl}/chat/completions`, {})).status).toBe(401);
    expect((await ask(`${baseUrl}/chat/completions`, {})).body).not.toContain("usage");
  });
});
