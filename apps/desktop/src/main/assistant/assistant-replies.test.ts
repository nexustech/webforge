import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { DraftRequest } from "../../shared/ipc/assistant.js";
import type { ToolClient } from "./assistant-calls.js";
import { type EndpointResult, OPENROUTER_BASE_URL } from "./assistant-providers.js";
import { createAssistantReplies } from "./assistant-replies.js";
import { emptyFile } from "./assistant-settings.js";
import type { ChatEndpoint } from "./chat-client.js";
import { cuttingServer, json } from "./cut-call.test-helper.js";

const PROJECT = "3f1b7c9e-0000-4000-8000-000000000001";
const SESSION = "session";
const REWRITE: DraftRequest = { kind: "rewrite", how: "shorter", text: "We bake every day." };

// The drafts' module comes with a site's first draft (#892), and its first import can take longer
// than a test's short limits: loaded once here.
beforeAll(async () => {
  await import("./drafts.js");
});

/** The replies, with a model on `endpoint` that `answer` stands in for, and their parts. */
function setUp(options: {
  readonly endpoint?: ChatEndpoint;
  readonly endpointResult?: () => Promise<EndpointResult>;
  readonly applying?: boolean;
  /** The model's answer to each call: the request's signal ends it, as fetch's. */
  readonly answer?: (signal: AbortSignal) => Response;
  /** The checks before sending pass once this settles: at once, by default. */
  readonly checks?: Promise<void>;
  /** A server in place of `answer`'s. */
  readonly fetchFn?: typeof fetch;
}) {
  const signals: AbortSignal[] = [];
  const fetchFn =
    options.fetchFn ??
    (vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const signal = init?.signal ?? new AbortController().signal;
      signals.push(signal);
      if (signal.aborted) throw signal.reason;
      return options.answer?.(signal) ?? new Response("");
    }) as unknown as typeof fetch);
  const settings = {
    read: vi.fn(async () => emptyFile(new Date())),
    addCost: vi.fn(async (_usd: number) => ({
      spentUsd: 0,
      limitUsd: 5,
      warned: false,
      reached: false,
    })),
  };
  const endpoint = vi.fn(
    options.endpointResult ??
      (async () => ({
        status: "ok" as const,
        endpoint: options.endpoint ?? { baseUrl: "https://openrouter.ai/api/v1" },
        model: "a/model",
      })),
  );
  const changed = vi.fn(async () => undefined);
  const replies = createAssistantReplies({
    fetchFn,
    projectOf: () => PROJECT,
    emit: vi.fn(),
    openExternal: vi.fn(),
    connectTools: vi.fn(async () => ({
      client: {
        listTools: vi.fn(async () => ({ tools: [] })),
        callTool: vi.fn(),
      } as unknown as ToolClient,
      close: async () => undefined,
    })),
    saveVersionBefore: vi.fn(),
    cancelQuestions: vi.fn(),
    changed,
    preflight: async () => {
      await options.checks;
      return { status: "ok", project: PROJECT };
    },
    endpoint,
    settings,
    held: {
      applying: (project) => options.applying === true && project === PROJECT,
      hold: vi.fn(),
      replace: vi.fn(),
      forget: vi.fn(),
      dropStale: vi.fn(),
    },
  });
  return { replies, endpoint, fetchFn, signals, settings, changed };
}

const encoded = (chunk: string) => new TextEncoder().encode(chunk);
const chunk = (text: string) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;

/**
 * A streamed answer that sends nothing for `startAfterMs` (a model reading its prompt), then
 * `text`; with `stall`, its first chunk and then nothing more. Its signal ends it, as fetch's.
 */
function slow(
  signal: AbortSignal,
  { text = "Fresh bread daily.", startAfterMs = 0, stall = false } = {},
): Response {
  return new Response(
    new ReadableStream({
      start: (controller) => {
        signal.addEventListener("abort", () => controller.error(signal.reason), { once: true });
        setTimeout(() => {
          if (signal.aborted) return;
          controller.enqueue(encoded(chunk(text)));
          if (stall) return;
          controller.enqueue(encoded("data: [DONE]\n\n"));
          controller.close();
        }, startAfterMs);
      },
    }),
  );
}

/** LM Studio on the local network, with the 5 minutes to start its endpoint gets (#2650). */
const LOCAL: ChatEndpoint = { baseUrl: "http://192.168.1.101:1234/v1", firstChunkMs: 5 * 60_000 };
const MINUTE = 60_000;

/**
 * Time that passes only as a test moves it, for the real limits: `AbortSignal.timeout` too, which
 * fake timers don't reach, so a limit set with it can't pass a test by never running out.
 */
function fakeTime() {
  vi.useFakeTimers();
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const timeout = new AbortController();
    setTimeout(() => timeout.abort(new DOMException("timed out", "TimeoutError")), ms);
    return timeout.signal;
  });
}

/** Where `promise` has got to: its answer, or `pending`. */
async function settled(promise: unknown): Promise<unknown> {
  return Promise.race([promise, Promise.resolve("pending")]);
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the assistant's replies (6.9b, #2004)", () => {
  it("starts no reply while the site's held changes are being applied", async () => {
    const { replies, endpoint } = setUp({
      applying: true,
      endpointResult: async () => ({ status: "not-signed-in" }),
    });
    expect(await replies.send("session", "Make the header blue", {})).toEqual({ status: "busy" });
    // Refused before anything else: no reply is taken, and no model asked.
    expect(endpoint).not.toHaveBeenCalled();
    expect(replies.replyingIn(PROJECT)).toBe(false);
  });
});

describe("a draft's time (#2660)", () => {
  it("waits for a local model that starts after 2 minutes (the bug)", async () => {
    // A cold model on the local network reads the prompt for longer than an internet draft's whole
    // 2 minutes; the draft gave up before its first word.
    fakeTime();
    const { replies } = setUp({
      endpoint: LOCAL,
      answer: (signal) => slow(signal, { startAfterMs: 2.5 * MINUTE }),
    });
    const drafting = replies.draft(SESSION, REWRITE, randomUUID());
    await vi.advanceTimersByTimeAsync(2.5 * MINUTE + 1);
    expect(await settled(drafting)).toMatchObject({ status: "ok", texts: ["Fresh bread daily."] });
  });

  it("gives an internet draft 2 minutes in all, as before", async () => {
    fakeTime();
    const { replies } = setUp({
      answer: (signal) => slow(signal, { startAfterMs: 2.5 * MINUTE }),
    });
    const drafting = replies.draft(SESSION, REWRITE, randomUUID());
    await vi.advanceTimersByTimeAsync(2 * MINUTE - 1_000);
    expect(await settled(drafting)).toBe("pending");
    await vi.advanceTimersByTimeAsync(1_001);
    expect(await settled(drafting)).toEqual({ status: "offline" });
  });

  it("gives a local model 5 minutes to start, and a minute between chunks, as a reply", async () => {
    fakeTime();
    const never = setUp({
      endpoint: LOCAL,
      answer: (signal) => slow(signal, { startAfterMs: 60 * MINUTE }),
    });
    const silent = never.replies.draft(SESSION, REWRITE, randomUUID());
    await vi.advanceTimersByTimeAsync(5 * MINUTE - 1_000);
    expect(await settled(silent)).toBe("pending");
    await vi.advanceTimersByTimeAsync(1_001);
    expect(await settled(silent)).toEqual({ status: "offline" });

    const stalls = setUp({
      endpoint: LOCAL,
      answer: (signal) => slow(signal, { startAfterMs: 3 * MINUTE, stall: true }),
    });
    const stalled = stalls.replies.draft(SESSION, REWRITE, randomUUID());
    // Started after 3 minutes, then nothing: given up on a minute later.
    await vi.advanceTimersByTimeAsync(4 * MINUTE - 1_000);
    expect(await settled(stalled)).toBe("pending");
    await vi.advanceTimersByTimeAsync(1_001);
    expect(await settled(stalled)).toEqual({ status: "offline" });
  });

  it("ends a draft at once on its Cancel, and the site may have another", async () => {
    const { replies, signals } = setUp({
      endpoint: LOCAL,
      // Answers long after: only Cancel can end it in time.
      answer: (signal) => slow(signal, { startAfterMs: 60_000 }),
    });
    const first = randomUUID();
    const drafting = replies.draft(SESSION, REWRITE, first);
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    const started = Date.now();
    await replies.cancelDraft(SESSION, first);
    expect(signals[0]?.aborted).toBe(true);
    expect(await drafting).toEqual({ status: "offline" });
    expect(Date.now() - started).toBeLessThan(500);
    // The site's draft is free at once: the next one isn't busy.
    const next = randomUUID();
    const nextDraft = replies.draft(SESSION, REWRITE, next);
    await vi.waitFor(() => expect(signals).toHaveLength(2));
    await replies.cancelDraft(SESSION, next);
    expect(await nextDraft).toEqual({ status: "offline" });
  });

  it("cancels only the draft it names: one asked since goes on", async () => {
    let calls = 0;
    const { replies, signals } = setUp({
      endpoint: LOCAL,
      answer: (signal) => {
        calls += 1;
        return calls === 1
          ? slow(signal, { startAfterMs: 60_000 })
          : slow(signal, { startAfterMs: 100, text: "Baked daily." });
      },
    });
    const rewrite = randomUUID();
    const first = replies.draft(SESSION, REWRITE, rewrite);
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    // Rewrite cancelled, and Draft with AI asked for straight away.
    await replies.cancelDraft(SESSION, rewrite);
    const draftWithAi = randomUUID();
    const second = replies.draft(SESSION, REWRITE, draftWithAi);
    await vi.waitFor(() => expect(signals).toHaveLength(2));
    // The first dialog's Cancel again, as a host that goes after its Cancel sends it.
    await replies.cancelDraft(SESSION, rewrite);
    // Nor does another opening's Cancel end it, though it names it.
    await replies.cancelDraft("another session", draftWithAi);
    expect(signals[1]?.aborted).toBe(false);
    expect(await first).toEqual({ status: "offline" });
    expect(await second).toMatchObject({ status: "ok", texts: ["Baked daily."] });
    expect(signals[1]?.aborted).toBe(false);
  });

  it("ends a draft cancelled while its checks run, before it asks the model", async () => {
    const checks = Promise.withResolvers<void>();
    const { replies, fetchFn } = setUp({ endpoint: LOCAL, checks: checks.promise });
    const id = randomUUID();
    const drafting = replies.draft(SESSION, REWRITE, id);
    await replies.cancelDraft(SESSION, id);
    checks.resolve();
    expect(await drafting).toEqual({ status: "offline" });
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("a cancelled draft's cost (#2670)", () => {
  const OPENROUTER: ChatEndpoint = {
    baseUrl: OPENROUTER_BASE_URL,
    key: "sk-or-v1-test",
    openRouter: { title: "Webforge", allowRetaining: false },
  };
  const target =
    (endpoint: ChatEndpoint): (() => Promise<EndpointResult>) =>
    async () => ({ status: "ok", endpoint, model: "a/model" });

  it("counts what OpenRouter billed for a draft cancelled part-way (the bug)", async () => {
    const server = cuttingServer();
    const { replies, settings, changed } = setUp({
      fetchFn: server.fetchFn,
      endpointResult: target(OPENROUTER),
    });
    const id = randomUUID();
    const drafting = replies.draft(SESSION, REWRITE, id);
    await vi.waitFor(() => expect(server.chats).toHaveLength(1));
    await replies.cancelDraft(SESSION, id);
    expect(await drafting).toEqual({ status: "offline" });
    await vi.waitFor(() => expect(settings.addCost).toHaveBeenCalledWith(0.02));
    expect(settings.addCost).toHaveBeenCalledTimes(1);
    expect(server.lookups).toHaveLength(1);
    // The window's month follows, without waiting for the next reply.
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
  });

  it("tells the window the month once a stopped reply's cut call is counted", async () => {
    const server = cuttingServer();
    const { replies, settings, changed } = setUp({
      fetchFn: server.fetchFn,
      endpointResult: target(OPENROUTER),
    });
    const sent = await replies.send(SESSION, "Make the header blue", {});
    if (sent.status !== "sending") throw new Error(`not sent: ${sent.status}`);
    await vi.waitFor(() => expect(server.chats).toHaveLength(1));
    await replies.stop(sent.replyId);
    await vi.waitFor(() => expect(settings.addCost).toHaveBeenCalledWith(0.02));
    // The reply's end told the window the month before this cost was known: it's told again.
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    expect(server.lookups).toHaveLength(1);
  });

  it("counts the usage streamed before the cut once, with no lookup", async () => {
    const server = cuttingServer({
      before: [
        { id: "gen-cut-1", choices: [{ delta: { content: "We bake" }, finish_reason: "stop" }] },
        { id: "gen-cut-1", usage: { prompt_tokens: 90, completion_tokens: 3, cost: 0.004 } },
      ],
    });
    const { replies, settings } = setUp({
      fetchFn: server.fetchFn,
      endpointResult: target(OPENROUTER),
    });
    const id = randomUUID();
    const drafting = replies.draft(SESSION, REWRITE, id);
    await vi.waitFor(() => expect(server.chats).toHaveLength(1));
    // Both chunks read before the Cancel.
    await new Promise((resolve) => setTimeout(resolve, 20));
    await replies.cancelDraft(SESSION, id);
    expect(await drafting).toEqual({ status: "offline" });
    await vi.waitFor(() => expect(settings.addCost).toHaveBeenCalledWith(0.004));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(settings.addCost).toHaveBeenCalledTimes(1);
    expect(server.lookups).toEqual([]);
  });

  it("counts a draft that its time limit ends", async () => {
    fakeTime();
    const server = cuttingServer();
    const { replies, settings } = setUp({
      fetchFn: server.fetchFn,
      endpointResult: target(OPENROUTER),
    });
    const drafting = replies.draft(SESSION, REWRITE, randomUUID());
    await vi.advanceTimersByTimeAsync(2 * MINUTE + 1);
    expect(await settled(drafting)).toEqual({ status: "offline" });
    await vi.waitFor(() => expect(settings.addCost).toHaveBeenCalledWith(0.02));
  });

  it("counts nothing from a local model or another server, and asks neither", async () => {
    for (const endpoint of [LOCAL, { baseUrl: "https://llm.example.com/v1", key: "sk-other" }]) {
      const server = cuttingServer();
      const { replies, settings } = setUp({
        fetchFn: server.fetchFn,
        endpointResult: target(endpoint),
      });
      const id = randomUUID();
      const drafting = replies.draft(SESSION, REWRITE, id);
      await vi.waitFor(() => expect(server.chats).toHaveLength(1));
      await replies.cancelDraft(SESSION, id);
      expect(await drafting).toEqual({ status: "offline" });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(settings.addCost).not.toHaveBeenCalled();
      expect(server.lookups).toEqual([]);
    }
  });

  it("waits for no lookup: the site's next draft isn't busy while one runs", async () => {
    const answer = Promise.withResolvers<Response>();
    const server = cuttingServer({ lookup: () => answer.promise });
    const { replies, settings } = setUp({
      fetchFn: server.fetchFn,
      endpointResult: target(OPENROUTER),
    });
    const first = randomUUID();
    const drafting = replies.draft(SESSION, REWRITE, first);
    await vi.waitFor(() => expect(server.chats).toHaveLength(1));
    await replies.cancelDraft(SESSION, first);
    expect(await drafting).toEqual({ status: "offline" });
    await vi.waitFor(() => expect(server.lookups).toHaveLength(1));
    // The lookup is still waiting, and the site may have another draft.
    const next = randomUUID();
    const nextDraft = replies.draft(SESSION, REWRITE, next);
    await vi.waitFor(() => expect(server.chats).toHaveLength(2));
    await replies.cancelDraft(SESSION, next);
    expect(await nextDraft).toEqual({ status: "offline" });
    // Once answered, the first draft's cost counts.
    answer.resolve(json({ data: { total_cost: 0.03 } }));
    await vi.waitFor(() => expect(settings.addCost).toHaveBeenCalledWith(0.03));
  });
});
