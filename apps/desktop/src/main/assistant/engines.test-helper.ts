import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { engineOf } from "./assistant-engine.js";
import { fakeModel } from "./copilot/fake-model.test-helper.js";
import { fakeRuntime } from "./copilot/fake-runtime.test-helper.js";
import type { FakeTurn, ModelRequest } from "./copilot/fake-runtime-process.test-helper.js";
import { createCopilotHolder } from "./copilot-holder.js";
import type { AssistantEngine } from "./reply-target.js";

/**
 * The assistant's two engines behind one made-up model (6.37c): what `answer` says at each model
 * call goes to one as OpenAI's API streams it, and to the other as the events of Copilot's runtime.
 */

/** The model, played by the test: given each call's number, from 1, and what it was sent. */
export type ModelAnswer = (call: number, request: ModelRequest) => FakeTurn;

/** One answer as an OpenAI-style server streams it, until `signal` aborts for one that hangs. */
function streamed(turn: FakeTurn, call: number, signal: AbortSignal | null | undefined): Response {
  if (turn.refused !== undefined) {
    return new Response("{}", { status: typeof turn.refused === "number" ? turn.refused : 500 });
  }
  const calls = turn.calls ?? [];
  const deltas: unknown[] = [];
  if (turn.text !== undefined) deltas.push({ delta: { content: turn.text } });
  calls.forEach(({ name, input = {} }, index) => {
    const asked = { name, arguments: JSON.stringify(input) };
    deltas.push({
      delta: { tool_calls: [{ index, id: `call-${call}-${index}`, function: asked }] },
    });
  });
  const finish = turn.finish ?? (calls.length > 0 ? "tool_calls" : "stop");
  if (turn.hangs !== true) deltas.push({ delta: {}, finish_reason: finish });
  const text = deltas
    .map((choice) => `data: ${JSON.stringify({ choices: [choice] })}\n\n`)
    .join("");
  return new Response(
    new ReadableStream({
      start: (controller) => {
        controller.enqueue(new TextEncoder().encode(text));
        if (turn.hangs !== true) return controller.close();
        signal?.addEventListener("abort", () => controller.error(signal.reason), { once: true });
      },
    }),
  );
}

/** A server on the internet, as `fetch`, and what it was sent. */
export function httpModel(answer: ModelAnswer) {
  const requests: ModelRequest[] = [];
  const fetchFn = (async (_url: string | URL | Request, init?: RequestInit) => {
    const body: ModelRequest = JSON.parse(String(init?.body));
    requests.push(body);
    return streamed(answer(requests.length, body), requests.length, init?.signal);
  }) as typeof fetch;
  return { fetchFn, requests };
}

/** An engine, ready for `answer`, and what its model is sent. */
type OpenEngine = (answer: ModelAnswer) => Promise<{
  readonly engine: AssistantEngine;
  readonly requests: readonly ModelRequest[];
}>;

/** The engine that answers over HTTP. */
const overHttp: OpenEngine = async (answer) => {
  const { fetchFn, requests } = httpModel(answer);
  const endpoint = { baseUrl: "https://model.example/v1" };
  return { engine: engineOf({ status: "ok", endpoint, model: "model-a" }, fetchFn), requests };
};

/**
 * Both engines, each opened with a model of the test's. Copilot's runs over one stand-in runtime,
 * its files in `dir`, until `close`.
 */
export function bothEngines(dir: string) {
  const userData = join(dir, "user-data");
  mkdirSync(userData);
  const runtime = fakeRuntime(join(dir, "program"));
  const copilot = createCopilotHolder({
    userData,
    path: runtime.path,
    token: async () => ({ status: "ok", token: "made-up-token", secondsLeft: 7_200 }),
    refused: async () => "provider-error",
  });
  const throughCopilot: OpenEngine = async (answer) => {
    const { address, requests } = await fakeModel(answer);
    runtime.plan({ model: address });
    return { engine: copilot.engine("model-a"), requests };
  };
  return { open: { http: overHttp, copilot: throughCopilot }, close: () => copilot.stop() };
}
