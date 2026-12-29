import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { AssistantEvent, DraftRequest } from "../../shared/ipc/assistant.js";
import { fakeTime } from "../fake-time.test-helper.js";
import type { ToolClient } from "./assistant-calls.js";
import { type EndpointResult, OPENROUTER_BASE_URL } from "./assistant-providers.js";
import { createAssistantReplies } from "./assistant-replies.js";
import { emptyFile } from "./assistant-settings.js";
import type { ChatEndpoint } from "./chat-client.js";
import { cuttingServer, json } from "./cut-call.test-helper.js";
import { createTold } from "./told.js";

vi.mock("./told.js", async (original) => {
  const actual = await original<typeof import("./told.js")>();
  return { ...actual, createTold: vi.fn(actual.createTold) };
});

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
  /** The site open now: {@link PROJECT}, unless another opens over it. */
  readonly project?: () => string;
}) {
  const project = options.project ?? (() => PROJECT);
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
  const emit = vi.fn<(event: AssistantEvent) => void>();
  const cancelQuestions = vi.fn();
  const held = {
    applying: (each: string) => options.applying === true && each === PROJECT,
    hold: vi.fn(),
    replace: vi.fn(),
    forget: vi.fn(),
    dropStale: vi.fn(),
  };
  const replies = createAssistantReplies({
    fetchFn,
    projectOf: () => project(),
    emit,
    openExternal: vi.fn(),
    connectTools: vi.fn(async () => ({
      client: {
        listTools: vi.fn(async () => ({ tools: [] })),
        callTool: vi.fn(),
      } as unknown as ToolClient,
      close: async () => undefined,
    })),
    saveVersionBefore: vi.fn(),
    cancelQuestions,
    changed,
    preflight: async () => {
      await options.checks;
      return { status: "ok", project: project() };
    },
    endpoint,
    settings,
    held,
  });
  return {
    replies,
    endpoint,
    fetchFn,
    signals,
    settings,
    changed,
    emit,
    cancelQuestions,
    held,
  };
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
        const timer = setTimeout(() => {
          if (signal.aborted) return;
          controller.enqueue(encoded(chunk(text)));
          if (stall) return;
          controller.enqueue(encoded("data: [DONE]\n\n"));
          controller.close();
        }, startAfterMs);
        signal.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            controller.error(signal.reason);
          },
          { once: true },
        );
      },
    }),
  );
}

/** LM Studio on the local network, with the 5 minutes to start its endpoint gets (#2650). */
const LOCAL: ChatEndpoint = { baseUrl: "http://192.168.1.101:1234/v1", firstChunkMs: 5 * 60_000 };
const MINUTE = 60_000;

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

describe("what the person told the assistant (#3075)", () => {
  it("is forgotten with its conversation: nothing of it stays in memory", async () => {
    const forget = vi.fn<(project: string) => void>();
    vi.mocked(createTold).mockReturnValueOnce({ in: () => [], forget });
    const { replies } = setUp({});
    await replies.newConversation(SESSION);
    expect(forget.mock.calls).toEqual([[PROJECT]]);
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
    expect(Date.now() - started).toBeLessThan(30_000);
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

describe("an opening's end (#2671)", () => {
  const OPENROUTER: ChatEndpoint = {
    baseUrl: OPENROUTER_BASE_URL,
    key: "sk-or-v1-test",
    openRouter: { title: "Webforge", allowRetaining: false },
  };
  /** The reply's end as the window was told it. */
  const endOf = (emit: { mock: { calls: [AssistantEvent][] } }, replyId: string) =>
    emit.mock.calls
      .map(([event]) => event)
      .find((event) => event.type === "reply-done" && event.replyId === replyId);

  it("frees a local draft's site at once: a new opening's draft isn't busy (the bug)", async () => {
    let calls = 0;
    const { replies, signals } = setUp({
      endpoint: LOCAL,
      // A slow model on this computer: the first draft would hold the site for ten minutes.
      answer: (signal) => {
        calls += 1;
        return calls === 1
          ? slow(signal, { startAfterMs: 10 * MINUTE })
          : slow(signal, { text: "Baked daily." });
      },
    });
    const drafting = replies.draft(SESSION, REWRITE, randomUUID());
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    // The window reloads: no Cancel comes.
    replies.endAll();
    expect(signals[0]?.aborted).toBe(true);
    // The reloaded page's draft, as soon as it's asked for.
    const again = replies.draft("reloaded", REWRITE, randomUUID());
    expect(await again).toMatchObject({ status: "ok", texts: ["Baked daily."] });
    expect(await drafting).toEqual({ status: "offline" });
  });

  it("ends a draft still in its checks, before it asks the model", async () => {
    const checks = Promise.withResolvers<void>();
    const { replies, fetchFn } = setUp({ endpoint: LOCAL, checks: checks.promise });
    const drafting = replies.draft(SESSION, REWRITE, randomUUID());
    replies.endAll();
    checks.resolve();
    expect(await drafting).toEqual({ status: "offline" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("leaves the next draft the site's when an ended one's call settles late", async () => {
    // The first call answers only when the test lets it, whatever its signal says.
    const late = Promise.withResolvers<void>();
    const calls: AbortSignal[] = [];
    const fetchFn = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const signal = init?.signal ?? new AbortController().signal;
      calls.push(signal);
      if (calls.length === 1) {
        await late.promise;
        return new Response("");
      }
      return slow(signal, { startAfterMs: 10 * MINUTE });
    }) as unknown as typeof fetch;
    const { replies } = setUp({ endpoint: LOCAL, fetchFn });
    const ended = replies.draft(SESSION, REWRITE, randomUUID());
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    replies.endAll();
    const next = replies.draft("reloaded", REWRITE, randomUUID());
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    // The ended draft's call settles now, and its draft with it.
    late.resolve();
    await vi.waitFor(async () => expect(await settled(ended)).not.toBe("pending"));
    // The next draft still holds the site.
    expect(await replies.draft("reloaded", REWRITE, randomUUID())).toEqual({ status: "busy" });
    replies.endAll();
    expect(await next).toEqual({ status: "offline" });
  });

  it("starts no reply for a message whose checks were still running (PR 2681's review)", async () => {
    const checks = Promise.withResolvers<void>();
    const { replies, fetchFn, emit } = setUp({ endpoint: LOCAL, checks: checks.promise });
    // Sent, then the window reloads while the settings and the keychain are read.
    const sending = replies.send(SESSION, "Make the header blue", {});
    replies.endAll();
    checks.resolve();
    expect(await sending).toEqual({ status: "offline" });
    expect(replies.replyingIn(PROJECT)).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
    // The reloaded page's message isn't busy.
    const next = await replies.send("reloaded", "Make the header blue", {});
    expect(next).toMatchObject({ status: "sending" });
    replies.endAll();
  });

  it("ends a reply under way as stopped, and its question with it", async () => {
    const { replies, signals, emit, cancelQuestions } = setUp({
      endpoint: LOCAL,
      answer: (signal) => slow(signal, { stall: true }),
    });
    const sent = await replies.send(SESSION, "Make the header blue", {});
    if (sent.status !== "sending") throw new Error(`not sent: ${sent.status}`);
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    replies.endAll();
    expect(signals[0]?.aborted).toBe(true);
    expect(cancelQuestions).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(endOf(emit, sent.replyId)).toMatchObject({ stop: "stopped" }));
    expect(replies.turnOf(PROJECT, sent.replyId)).toMatchObject({
      state: "done",
      stop: "stopped",
    });
  });

  it("asks nothing of the window with nothing under way", () => {
    const { replies, cancelQuestions } = setUp({});
    replies.endAll();
    expect(cancelQuestions).not.toHaveBeenCalled();
  });

  it("leaves the conversation and the site's held changes as they are", async () => {
    const { replies, held } = setUp({ endpoint: LOCAL, answer: (signal) => slow(signal) });
    const sent = await replies.send(SESSION, "Make the header blue", {});
    if (sent.status !== "sending") throw new Error(`not sent: ${sent.status}`);
    await vi.waitFor(() => expect(replies.replyingIn(PROJECT)).toBe(false));
    replies.endAll();
    expect(held.forget).not.toHaveBeenCalled();
    expect(held.replace).toHaveBeenCalledTimes(1);
    expect(replies.conversations.get(PROJECT)).toHaveLength(1);
  });

  it("ends only the site that closed: another opened over it then goes on", async () => {
    // A hand-off: the site closes, and only then is the next one open (`#replaceWith`).
    let open = PROJECT;
    const { replies, signals, emit } = setUp({
      endpoint: LOCAL,
      project: () => open,
      answer: (signal) => slow(signal, { startAfterMs: signals.length > 2 ? 100 : 10 * MINUTE }),
    });
    const drafting = replies.draft(SESSION, REWRITE, randomUUID());
    const sent = await replies.send(SESSION, "Make the header blue", {});
    if (sent.status !== "sending") throw new Error(`not sent: ${sent.status}`);
    await vi.waitFor(() => expect(signals).toHaveLength(2));
    replies.endAll();
    open = "7d6c5b4a-3f2e-4d1c-8b0a-9f8e7d6c5b4a";
    const next = replies.draft("handed over", REWRITE, randomUUID());
    const nextReply = await replies.send("handed over", "Add our hours", {});
    if (nextReply.status !== "sending") throw new Error(`not sent: ${nextReply.status}`);
    expect(await drafting).toEqual({ status: "offline" });
    await vi.waitFor(() => expect(endOf(emit, sent.replyId)).toMatchObject({ stop: "stopped" }));
    // The next site's draft and reply run to their ends.
    expect(await next).toMatchObject({ status: "ok" });
    await vi.waitFor(() => expect(endOf(emit, nextReply.replyId)).toMatchObject({ stop: "end" }));
  });

  it("counts an ended draft's and reply's cut calls once, with lookups the end doesn't stop", async () => {
    const answers = [Promise.withResolvers<Response>(), Promise.withResolvers<Response>()];
    const server = cuttingServer({
      lookup: (tries) => answers[tries - 1]?.promise ?? json({}, 404),
    });
    const { replies, settings } = setUp({
      fetchFn: server.fetchFn,
      endpointResult: async () => ({ status: "ok", endpoint: OPENROUTER, model: "a/model" }),
    });
    const drafting = replies.draft(SESSION, REWRITE, randomUUID());
    const sent = await replies.send(SESSION, "Make the header blue", {});
    if (sent.status !== "sending") throw new Error(`not sent: ${sent.status}`);
    await vi.waitFor(() => expect(server.chats).toHaveLength(2));
    replies.endAll();
    expect(await drafting).toEqual({ status: "offline" });
    await vi.waitFor(() => expect(server.lookups).toHaveLength(2));
    // Both lookups are still waiting, after the end: answered now, each is counted.
    expect(server.lookups.every(({ init }) => init.signal?.aborted !== true)).toBe(true);
    answers[0]?.resolve(json({ data: { total_cost: 0.02 } }));
    answers[1]?.resolve(json({ data: { total_cost: 0.03 } }));
    await vi.waitFor(() => expect(settings.addCost).toHaveBeenCalledTimes(2));
    expect(settings.addCost.mock.calls.map(([usd]) => usd).sort()).toEqual([0.02, 0.03]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(server.lookups).toHaveLength(2);
    expect(settings.addCost).toHaveBeenCalledTimes(2);
  });
});
