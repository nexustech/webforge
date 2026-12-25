import { createServer } from "node:http";
import type { Page } from "@playwright/test";
import { listenOnUsablePort } from "@webforge/publish/ports";

// A stand-in for LM Studio on this computer (#2657), for the assistant to be turned on with no key
// and nothing sent off the computer: the app reaches it by the assistant's own LM Studio setting,
// as a person's does, so nothing in the app is there for tests. It lists one model and answers
// every message with the same words, streamed, never a tool call.

/** The only model it has. */
const MODEL = "stand-in-model";

/** What it answers every message with. */
export const MODEL_REPLY =
  "I can help with that. Tell me which page you'd like to start with, and what it should say.";

/** The stand-in, running. */
export type ModelServer = {
  /** Its address up to `/v1`, as the assistant's LM Studio setting takes it. */
  readonly baseUrl: string;
  /** How many messages it has answered. */
  answered(): number;
  close(): Promise<void>;
};

/** Starts it on a free port of 127.0.0.1. */
export async function startModelServer(): Promise<ModelServer> {
  let answered = 0;
  const server = createServer((request, response) => {
    // What was asked isn't read: the answer never depends on it.
    request.resume();
    if (request.method === "GET" && request.url === "/v1/models") {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ data: [{ id: MODEL }] }));
      return;
    }
    if (request.method === "POST" && request.url === "/v1/chat/completions") {
      answered++;
      const chunk = (delta: object, finish: string | null) =>
        `data: ${JSON.stringify({ choices: [{ delta, finish_reason: finish }] })}\n\n`;
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      response.end(`${chunk({ content: MODEL_REPLY }, null)}${chunk({}, "stop")}data: [DONE]\n\n`);
      return;
    }
    response.writeHead(404);
    response.end();
  });
  const port = await listenOnUsablePort(server, "127.0.0.1");
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    answered: () => answered,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        // The app keeps its connection open for a next request, which `close` would wait for.
        server.closeAllConnections();
      }),
  };
}

/** The assistant's settings, as its settings dialog changes them through the preload API. */
type AssistantWindow = {
  webforge: {
    assistant: {
      update(settings: {
        provider: { kind: "openrouter" } | { kind: "lmstudio"; baseUrl: string };
        modelId?: string;
      }): Promise<unknown>;
      setEnabled(enabled: boolean, version: number): Promise<unknown>;
    };
  };
};

/** Has the assistant ask `server`, as choosing LM Studio and its model in its settings does. */
export async function askModelServer(page: Page, { baseUrl }: ModelServer): Promise<void> {
  await page.evaluate(
    ([url, modelId]) =>
      (window as unknown as AssistantWindow).webforge.assistant
        .update({ provider: { kind: "lmstudio", baseUrl: url }, modelId })
        .then(() => undefined),
    [baseUrl, MODEL] as const,
  );
}

/** Turns the assistant off, which takes its consent back, and has it ask OpenRouter again. */
export async function assistantAsNew(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const { assistant } = (window as unknown as AssistantWindow).webforge;
    await assistant.setEnabled(false, 1);
    await assistant.update({ provider: { kind: "openrouter" } });
  });
}
