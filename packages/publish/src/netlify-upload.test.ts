import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { netlifyClient } from "./netlify.js";
import { listenOnUsablePort } from "./ports.js";

// How a file goes to Netlify (#2850), over HTTP with Node's own `fetch`, as in the export worker:
// what a stand-in `fetch` can't show is its wait for an answer, and what a stream can't be sent
// again to.

/** Node's `fetch` waits five minutes for an answer unless told: `ms` here, so a test can see it. */
async function fetchWaiting(ms: number): Promise<typeof fetch> {
  await fetch("data:,loads-undici");
  const { constructor: Agent } = (globalThis as unknown as Record<symbol, object>)[
    Symbol.for("undici.globalDispatcher.1")
  ] as { constructor: new (options: { headersTimeout: number }) => object };
  const dispatcher = new Agent({ headersTimeout: ms });
  return (input, init) => fetch(input, { ...init, dispatcher } as RequestInit);
}

type Received = { readonly length: string | undefined; readonly data: Buffer };

/** Closes each test's server. */
const closers: (() => void)[] = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
});

/** A server answering each request with the next of `answers`, and what each sent it whole. */
async function serverOf(
  ...answers: ((
    request: IncomingMessage,
    response: ServerResponse,
    received: Received[],
  ) => unknown)[]
) {
  const received: Received[] = [];
  let asked = 0;
  const server = createServer((request, response) => {
    request.on("error", () => undefined);
    void answers[asked++]?.(request, response, received);
  });
  const port = await listenOnUsablePort(server, "127.0.0.1");
  closers.push(() => {
    server.closeAllConnections();
    server.close();
  });
  return { apiBase: `http://127.0.0.1:${port}`, received, asked: () => asked };
}

/** Takes the whole file, `bytesPerMs` at a time if given, then answers. */
const takes =
  (bytesPerMs?: number) =>
  async (request: IncomingMessage, response: ServerResponse, received: Received[]) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
      chunks.push(chunk as Buffer);
      if (bytesPerMs !== undefined) {
        await new Promise((resolve) => setTimeout(resolve, (chunk as Buffer).length / bytesPerMs));
      }
    }
    received.push({ length: request.headers["content-length"], data: Buffer.concat(chunks) });
    response.end("{}");
  };

/** Answers `status` once a little of the file has come, and keeps nothing of the rest. */
const refuses =
  (status: number, headers: Record<string, string> = {}) =>
  (request: IncomingMessage, response: ServerResponse) =>
    request.once("data", () => {
      request.resume();
      response.writeHead(status, headers).end("{}");
    });

/** Closes the connection once a little of the file has come. */
const hangsUp = (request: IncomingMessage) => request.once("data", () => request.destroy());

const upload = async (
  apiBase: string,
  data: Uint8Array,
  given: { signal?: AbortSignal; movedOn?: () => void; fetch?: typeof fetch } = {},
) => {
  const doFetch = given.fetch === undefined ? {} : { fetch: given.fetch };
  const client = netlifyClient({ token: "test-only-token", apiBase, retryBaseMs: 1, ...doFetch });
  return client.uploadFile("deploy-1", "menu.pdf", data, given.signal, given.movedOn);
};

describe("a file sent to Netlify (#2850)", { timeout: 30_000 }, () => {
  it("arrives whole, with its length, though it takes longer than fetch waits for an answer", async () => {
    // About 5 seconds, against a wait of 2.
    const { apiBase, received, asked } = await serverOf(takes(2_000));
    const data = randomBytes(10_000_000);
    const movedOn = vi.fn();

    await upload(apiBase, data, { movedOn, fetch: await fetchWaiting(2_000) });

    expect(asked()).toBe(1);
    expect(received[0]?.length).toBe("10000000");
    expect(received[0]?.data.equals(data)).toBe(true);
    // Each piece taken, and the end.
    expect(movedOn).toHaveBeenCalledTimes(Math.ceil(10_000_000 / 65_536) + 1);
  });

  it("goes with a length of nothing when it's empty", async () => {
    const { apiBase, received } = await serverOf(takes());
    await upload(apiBase, new Uint8Array());
    expect(received).toEqual([{ length: "0", data: Buffer.alloc(0) }]);
  });

  it.each([
    ["Netlify answers 429", refuses(429, { "Retry-After": "0" })],
    ["Netlify answers 503", refuses(503)],
    ["the connection closes", hangsUp],
  ])("is sent again from its start when %s part-way", async (_when, first) => {
    const { apiBase, received, asked } = await serverOf(first, takes());
    const data = randomBytes(3_000_000);

    await upload(apiBase, data);

    expect(asked()).toBe(2);
    expect(received[0]?.data.equals(data)).toBe(true);
  });

  it("stops as cancelled, not as a network failure, when cancelled part-way", async () => {
    const cancel = new AbortController();
    const { apiBase, asked } = await serverOf((request) => {
      request.once("data", () => {
        request.pause();
        cancel.abort();
      });
    });

    await expect(
      upload(apiBase, randomBytes(3_000_000), { signal: cancel.signal }),
    ).rejects.toMatchObject({ code: "cancelled" });
    expect(asked()).toBe(1);
  });

  it("fails at once on a redirect, saying Netlify gave one", async () => {
    const { apiBase, asked } = await serverOf(refuses(307, { Location: "/elsewhere" }), takes());

    await expect(upload(apiBase, randomBytes(3_000_000))).rejects.toMatchObject({
      code: "failed",
      message: "Netlify answered 307 to PUT /deploys/deploy-1/files/menu.pdf",
    });
    expect(asked()).toBe(1);
  });

  it("counts nothing a failed try's file is still read for", async () => {
    const movedOn = vi.fn();
    let first: ReadableStreamDefaultReader<Uint8Array> | undefined;
    const fake: typeof fetch = async (_input, init) => {
      const reader = (init as { body: ReadableStream<Uint8Array> }).body.getReader();
      await reader.read();
      if (first !== undefined) return new Response("{}");
      first = reader;
      throw new TypeError("fetch failed");
    };
    await upload("http://127.0.0.1", new Uint8Array(200_000), { movedOn, fetch: fake });
    expect(movedOn).toHaveBeenCalledTimes(2);

    await first?.read();
    expect(movedOn).toHaveBeenCalledTimes(2);
  });
});
