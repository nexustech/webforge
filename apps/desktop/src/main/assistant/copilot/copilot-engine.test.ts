import type { CreateSessionOptions, SessionEvent } from "@microsoft/copilot-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loggedLines } from "../../log-capture.test-helper.js";
import { REPLY_CAPS, type ReplyRequest } from "../reply-rules.js";
import { replyRequest, toolLayer } from "../tool-layer.test-helper.js";
import type { CopilotUse } from "./begin.js";
import { copilotDraft } from "./copilot-draft.js";
import { copilotReply } from "./copilot-reply.js";
import type { RuntimeHold } from "./runtime.js";
import { madeUpTokens } from "./token-source.test-helper.js";

// How long a reply and a draft wait, and how they let go, on a stopped clock (6.37c): the session
// is the test's own. What they do with a runtime is `both-engines.test.ts`'s and
// `copilot-replies.test.ts`'s.

const MINUTE = 60_000;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** A session the test speaks for: its events are what `say` gives. */
function stubSession({ opens = true, closes = true } = {}) {
  const never = () => new Promise<never>(() => undefined);
  let options: CreateSessionOptions | undefined;
  const { promise: finished, resolve: finish } = Promise.withResolvers<undefined>();
  const session = {
    rpc: {
      tools: {
        initializeAndValidate: async () => ({}),
        getCurrentMetadata: async () => ({ tools: options?.tools?.definitions ?? [] }),
      },
    },
    sendAndWait: () => finished,
    abort: vi.fn(closes ? async () => undefined : never),
    disconnect: vi.fn(closes ? async () => undefined : never),
  };
  const createSession = (given: CreateSessionOptions) => {
    options = given;
    return opens ? Promise.resolve(session) : never();
  };
  const release = vi.fn();
  const refused = vi.fn<CopilotUse["tokens"]["refused"]>(async () => "provider-error");
  const copilot: CopilotUse = {
    hold: async () =>
      ({
        status: "held",
        client: { createSession },
        folder: {},
        release,
      }) as unknown as RuntimeHold,
    tokens: { ...madeUpTokens, refused },
  };
  return {
    copilot,
    ...{ session, release, refused },
    /** Sends an event as the runtime does. */
    say: async (type: SessionEvent["type"], data: object = {}) => {
      options?.events?.onEvent?.({ type, data } as unknown as SessionEvent);
      await vi.advanceTimersByTimeAsync(0);
    },
    /** The runtime calls a tool of ours: its answer, once it has one. */
    call: (name: string, id: string, input: object = {}) => {
      const tool = options?.tools?.definitions?.find((each) => each.name === name);
      return tool?.handler?.(input, { toolCallId: id } as never);
    },
    finish: () => finish(undefined),
  };
}

/** A reply under way, and whether it has ended. */
async function replying(stub: ReturnType<typeof stubSession>, more: Partial<ReplyRequest> = {}) {
  const ended = vi.fn();
  const { client } = toolLayer({
    outline: () => ({ status: "done", data: "the outline" }),
    pageTree: () => ({ status: "done", data: "the tree" }),
  });
  void copilotReply(stub.copilot, "model-a", replyRequest(client, more)).then(ended);
  await vi.advanceTimersByTimeAsync(0);
  return ended;
}

/** The model asks for one call to `name`, numbered as every first call is. */
const asks = async (stub: ReturnType<typeof stubSession>, name: string, input: object = {}) => {
  await stub.say("assistant.turn_start");
  await stub.say("assistant.streaming_delta");
  await stub.say("assistant.message", {
    content: "",
    toolRequests: [{ toolCallId: "call-1", name, arguments: input }],
  });
  // Not awaited here: its answer may be the person's, and the clock has to move first.
  return { answered: stub.call(name, "call-1", input) };
};

const OFFLINE = expect.objectContaining({ status: "failed", error: "offline" });

describe("how long a reply through Copilot waits (6.37c)", () => {
  it("is five minutes for a model call's first piece, then one between pieces", async () => {
    const stub = stubSession();
    const ended = await replying(stub);
    await stub.say("assistant.turn_start");
    await vi.advanceTimersByTimeAsync(5 * MINUTE - 1_000);
    // Its thinking counts, where it sends it.
    await stub.say("assistant.reasoning_delta", { deltaContent: "Hm" });
    await vi.advanceTimersByTimeAsync(MINUTE - 1_000);
    await stub.say("assistant.message_delta", { deltaContent: "Hel" });
    await vi.advanceTimersByTimeAsync(MINUTE - 1_000);
    expect(ended).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ended).toHaveBeenCalledWith(OFFLINE);
  });

  it("ends at five minutes when nothing comes at all", async () => {
    const stub = stubSession();
    const ended = await replying(stub);
    await vi.advanceTimersByTimeAsync(5 * MINUTE - 1);
    expect(ended).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(ended).toHaveBeenCalledWith(OFFLINE);
  });

  it("has no end while the person has a question, an hour or more", async () => {
    const stub = stubSession();
    const answer = Promise.withResolvers<{ answer: string }>();
    const ended = await replying(stub, { ask: () => answer.promise });
    const { answered } = await asks(stub, "askPerson", {
      ...{ topic: "Colour", question: "Which colour?", answers: ["Blue", "Red"] },
    });
    await vi.advanceTimersByTimeAsync(90 * MINUTE);
    expect(ended).not.toHaveBeenCalled();
    answer.resolve({ answer: "Blue" });
    await vi.advanceTimersByTimeAsync(0);
    expect(await answered).toMatchObject({
      textResultForLlm: expect.stringContaining('"answer":"Blue"'),
    });
    await stub.say("assistant.turn_start");
    stub.finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(ended).toHaveBeenCalledWith(expect.objectContaining({ status: "done", stop: "end" }));
  });

  it("gives a session half a minute to open, then asks about the token", async () => {
    loggedLines();
    const stub = stubSession({ opens: false });
    const ended = await replying(stub);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(stub.refused).toHaveBeenCalledWith("made-up-token", "other");
    expect(ended).toHaveBeenCalledWith(expect.objectContaining({ error: "provider-error" }));
    expect(stub.release).toHaveBeenCalledTimes(1);
  });

  it("isn't for the runtime to hear of Stop: it's let go once it has had its time", async () => {
    const stub = stubSession({ closes: false });
    const stop = new AbortController();
    const ended = await replying(stub, { signal: stop.signal });
    await stub.say("assistant.turn_start");
    stop.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(ended).toHaveBeenCalledWith(expect.objectContaining({ stop: "stopped" }));
    expect(stub.session.abort).toHaveBeenCalledTimes(1);
    expect(stub.release).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(stub.session.disconnect).toHaveBeenCalledTimes(1);
    expect(stub.release).toHaveBeenCalledTimes(1);
  });

  it("ends one message that runs past what a model call may write", async () => {
    const stub = stubSession();
    const ended = await replying(stub);
    const half = "x".repeat((REPLY_CAPS.maxTokens * 4) / 2);
    // Each message has the whole of it: the first's words don't count toward the second's.
    for (const _message of [1, 2]) {
      await stub.say("assistant.turn_start");
      for (const deltaContent of [half, half])
        await stub.say("assistant.message_delta", { deltaContent });
    }
    expect(ended).not.toHaveBeenCalled();
    await stub.say("assistant.message_delta", { deltaContent: "x" });
    expect(ended).toHaveBeenCalledWith(expect.objectContaining({ stop: "max-tokens" }));
  });
});

describe("what a reply through Copilot makes of its events (6.37c)", () => {
  const completes = (stub: ReturnType<typeof stubSession>, success = true) =>
    stub.say("tool.execution_complete", { toolCallId: "call-1", success });

  it("answers each call with its own answer, when the model numbers them afresh", async () => {
    const stub = stubSession();
    await replying(stub);
    const first = await asks(stub, "outline");
    expect(await first.answered).toMatchObject({
      textResultForLlm: expect.stringContaining("the outline"),
    });
    await completes(stub);
    const second = await asks(stub, "pageTree");
    expect(await second.answered).toMatchObject({
      textResultForLlm: expect.stringContaining("the tree"),
    });
  });

  it("notices a tool that isn't ours under the number of one that was", async () => {
    const lines = loggedLines();
    const stub = stubSession();
    const ended = await replying(stub);
    await (await asks(stub, "outline")).answered;
    await completes(stub);
    await stub.say("assistant.turn_start");
    await stub.say("tool.execution_start", { toolCallId: "call-1", toolName: "shell" });
    await completes(stub);
    expect(ended).toHaveBeenCalledWith(expect.objectContaining({ error: "provider-error" }));
    expect(lines.join("")).toContain("copilot-not-ours");
  });

  it("reads the tool list once for a message's made-up names, and Stop doesn't wait for it", async () => {
    const stub = stubSession();
    const stop = new AbortController();
    const ended = await replying(stub, { signal: stop.signal });
    const { tools } = stub.session.rpc;
    const reads = vi.spyOn(tools, "getCurrentMetadata");
    const names = ["shell", "view", "grep"];
    const madeUp = (id: string) =>
      stub.say("assistant.message", {
        content: "",
        toolRequests: names.map((name) => ({ toolCallId: `${id}-${name}`, name })),
      });
    await stub.say("assistant.turn_start");
    await madeUp("a");
    expect(reads).toHaveBeenCalledTimes(1);
    // The runtime goes quiet as it's asked again.
    reads.mockImplementation(() => new Promise<never>(() => undefined));
    await stub.say("assistant.turn_start");
    await madeUp("b");
    expect(reads).toHaveBeenCalledTimes(2);
    stop.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(ended).toHaveBeenCalledWith(expect.objectContaining({ stop: "stopped" }));
  });

  it("takes a tool list that can't be read for a runtime that has gone, not for one with more tools", async () => {
    const lines = loggedLines();
    const stub = stubSession();
    const ended = await replying(stub);
    vi.spyOn(stub.session.rpc.tools, "getCurrentMetadata").mockRejectedValue(new Error("Closed"));
    await asks(stub, "madeUp");
    expect(ended).toHaveBeenCalledWith(expect.objectContaining({ error: "failed" }));
    expect(lines.join("")).toContain("copilot-exit");
    expect(lines.join("")).not.toContain("copilot-not-ours");
  });

  it("logs nothing when a sign-out stops the runtime as its tool list is read", async () => {
    const lines = loggedLines();
    const stub = stubSession();
    const token = vi.fn(stub.copilot.tokens.token);
    const copilot = { ...stub.copilot, tokens: { ...stub.copilot.tokens, token } };
    const ended = await replying({ ...stub, copilot });
    vi.spyOn(stub.session.rpc.tools, "getCurrentMetadata").mockRejectedValue(new Error("Closed"));
    token.mockResolvedValue({ status: "not-signed-in" });
    await asks(stub, "madeUp");
    expect(ended).toHaveBeenCalledWith(expect.objectContaining({ error: "not-signed-in" }));
    expect(lines).toEqual([]);
  });

  it("ends when the connection breaks part way through the words, and says none twice", async () => {
    const stub = stubSession();
    const onText = vi.fn();
    const ended = await replying(stub, { onText });
    await stub.say("assistant.turn_start");
    // Before any word, the runtime asks again and nobody need know.
    await stub.say("model.call_failure", { transportErrorKind: "connection_reset" });
    expect(ended).not.toHaveBeenCalled();
    await stub.say("assistant.message_delta", { messageId: "a", deltaContent: "The first half" });
    await stub.say("model.call_failure", { transportErrorKind: "connection_reset" });
    await stub.say("assistant.message_delta", { messageId: "b", deltaContent: "The whole of it" });
    expect(ended).toHaveBeenCalledWith(OFFLINE);
    expect(onText.mock.calls).toEqual([["The first half"]]);
  });

  it("gives the words of an answer that comes whole, once", async () => {
    const stub = stubSession();
    const onText = vi.fn();
    await replying(stub, { onText });
    await stub.say("assistant.turn_start");
    await stub.say("assistant.message_delta", { messageId: "a", deltaContent: "In pieces. " });
    await stub.say("assistant.message", { messageId: "a", content: "In pieces. " });
    await stub.say("assistant.turn_start");
    await stub.say("assistant.message", { messageId: "b", content: "Whole." });
    expect(onText.mock.calls).toEqual([["In pieces. "], ["Whole."]]);
  });

  it("ends with suggestions the runtime refused itself, as over HTTP", async () => {
    const stub = stubSession();
    const ended = await replying(stub);
    await stub.say("assistant.turn_start");
    await stub.say("assistant.message", {
      content: "All done.",
      toolRequests: [{ toolCallId: "call-1", name: "suggestNext", arguments: {} }],
    });
    await completes(stub, false);
    expect(ended).toHaveBeenCalledWith(expect.objectContaining({ stop: "end", suggestions: [] }));
  });

  it.each([
    ["model.call_failure", { statusCode: 400, errorCode: "model_not_supported" }],
    ["session.error", { errorType: "query", statusCode: 404 }],
  ] as const)("says a model that's gone is gone, by its %s", async (type, data) => {
    const stub = stubSession();
    const ended = await replying(stub);
    await stub.say("assistant.turn_start");
    await stub.say(type, data);
    expect(ended).toHaveBeenCalledWith(expect.objectContaining({ error: "model-unavailable" }));
  });

  it("answers both of two calls the model gave one id, with both answers", async () => {
    const lines = loggedLines();
    const stub = stubSession();
    const ended = vi.fn();
    let read = 0;
    const { client } = toolLayer({
      outline: () => {
        read += 1;
        return { status: "done", data: `outline ${read}` };
      },
    });
    void copilotReply(stub.copilot, "model-a", replyRequest(client)).then(ended);
    await vi.advanceTimersByTimeAsync(0);
    await stub.say("assistant.turn_start");
    const twice = { toolCallId: "call-1", name: "outline", arguments: {} };
    await stub.say("assistant.message", { content: "", toolRequests: [twice, twice] });
    const answers = [stub.call("outline", "call-1"), stub.call("outline", "call-1")];
    for (const answer of answers) {
      expect(await answer).toMatchObject({
        textResultForLlm: expect.stringMatching(/outline 1.*outline 2/s),
      });
      await completes(stub);
    }
    expect(ended).not.toHaveBeenCalled();
    expect(lines).toEqual([]);
  });

  it("notices a call nothing asked for, done under the number of one that was", async () => {
    loggedLines();
    const stub = stubSession();
    const ended = await replying(stub);
    await (await asks(stub, "outline")).answered;
    await completes(stub);
    await stub.say("assistant.turn_start");
    await completes(stub);
    expect(ended).toHaveBeenCalledWith(expect.objectContaining({ error: "provider-error" }));
  });

  it("lets the runtime go when the consent can't be read as it starts", async () => {
    const stub = stubSession();
    const token = vi
      .fn(stub.copilot.tokens.token)
      .mockResolvedValueOnce({ status: "ok", token: "made-up-token", secondsLeft: 7_200 })
      .mockRejectedValueOnce(new Error("Locked"));
    const copilot = { ...stub.copilot, tokens: { ...stub.copilot.tokens, token } };
    const ended = await replying({ ...stub, copilot });
    expect(ended).toHaveBeenCalledWith(expect.objectContaining({ error: "failed" }));
    expect(stub.release).toHaveBeenCalledTimes(1);
  });
});

/**
 * One answer of the model's in several messages, as the runtime gives one that came through
 * OpenAI's Responses API: its words first, in pieces, then each message, a call started before the
 * messages after it. Gives each call's answer.
 */
describe("a model's answer in several messages (6.37c)", () => {
  type Part = { readonly text: string } | { readonly call: string; readonly input?: object };
  const saysIn = async (stub: ReturnType<typeof stubSession>, parts: readonly Part[]) => {
    await stub.say("assistant.turn_start");
    for (const [index, part] of parts.entries()) {
      if (!("text" in part)) continue;
      const messageId = `part-${index}`;
      await stub.say("assistant.message_delta", { messageId, deltaContent: part.text });
    }
    const answers: (Promise<unknown> | undefined)[] = [];
    for (const [chunkIndex, part] of parts.entries()) {
      const id = `call-${chunkIndex}`;
      const { call = undefined, input = {} } = "call" in part ? part : {};
      await stub.say("assistant.message", {
        ...{ messageId: `part-${chunkIndex}`, chunkIndex, chunkCount: parts.length },
        content: "text" in part ? part.text : "",
        toolRequests: call === undefined ? [] : [{ toolCallId: id, name: call, arguments: input }],
      });
      if (call === undefined) continue;
      await stub.say("tool.execution_start", { toolCallId: id, toolName: call });
      answers.push(Promise.resolve(stub.call(call, id, input)));
    }
    await vi.advanceTimersByTimeAsync(0);
    return answers;
  };
  const step = () => ({
    status: "done",
    label: "Edited",
    entryId: "h1",
    target: { pageId: "home" },
  });
  /** A reply whose site has one change to make, `editText`. */
  const editing = async (
    stub: ReturnType<typeof stubSession>,
    more: Partial<ReplyRequest> = {},
  ) => {
    const ended = vi.fn();
    const { client, called } = toolLayer({ editText: step });
    void copilotReply(stub.copilot, "model-a", replyRequest(client, more)).then(ended);
    await vi.advanceTimersByTimeAsync(0);
    return { ended, called };
  };

  it("says each of its texts once", async () => {
    const stub = stubSession();
    const onText = vi.fn();
    const { ended } = await editing(stub, { onText });
    await Promise.all(await saysIn(stub, [{ text: "First. " }, { text: "Second." }]));
    stub.finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(onText.mock.calls).toEqual([["First. "], ["Second."]]);
    expect(ended).toHaveBeenCalledWith(expect.objectContaining({ status: "done", stop: "end" }));
  });

  it("makes no change it asked for beside a question", async () => {
    const stub = stubSession();
    const { called } = await editing(stub, { ask: async () => ({ answer: "Blue" }) });
    const question = { topic: "Colour", question: "Which colour?", answers: ["Blue", "Red"] };
    const [asked, changed] = await saysIn(stub, [
      { call: "askPerson", input: question },
      { text: "Making it blue." },
      { call: "editText" },
    ]);
    expect(await asked).toMatchObject({ textResultForLlm: expect.stringContaining("Blue") });
    expect(await changed).toMatchObject({ textResultForLlm: expect.stringContaining("not-run") });
    expect(called).toEqual([]);
  });

  it("ends the reply with its suggestions, when its last words came before them", async () => {
    const stub = stubSession();
    const { ended } = await editing(stub);
    await Promise.all(await saysIn(stub, [{ call: "editText" }]));
    // Not answered: the reply has ended.
    void (await saysIn(stub, [
      { text: "All done." },
      { call: "suggestNext", input: { suggestions: ["Add a photo"] } },
    ]));
    expect(ended).toHaveBeenCalledWith(
      expect.objectContaining({ status: "done", stop: "end", suggestions: ["Add a photo"] }),
    );
  });

  it("goes on when the runtime answers one of its calls before the rest has come", async () => {
    const stub = stubSession();
    const { called } = await editing(stub);
    await stub.say("assistant.turn_start");
    const message = (chunkIndex: number, id: string, name: string) =>
      stub.say("assistant.message", {
        ...{ messageId: id, chunkIndex, chunkCount: 2, content: "" },
        toolRequests: [{ toolCallId: id, name, arguments: {} }],
      });
    await message(0, "a", "editText");
    // Its input wasn't JSON: it never reaches us.
    await stub.say("tool.execution_complete", { toolCallId: "a", success: false });
    await message(1, "b", "editText");
    expect(await stub.call("editText", "b")).toMatchObject({
      textResultForLlm: expect.stringContaining("h1"),
    });
    expect(called).toHaveLength(1);
  });

  it("is given up when the rest never comes, though a call of it waits", async () => {
    const stub = stubSession();
    const { ended, called } = await editing(stub);
    await stub.say("assistant.turn_start");
    await stub.say("assistant.streaming_delta");
    await stub.say("assistant.message", {
      ...{ messageId: "a", chunkIndex: 0, chunkCount: 2, content: "" },
      toolRequests: [{ toolCallId: "a", name: "editText", arguments: {} }],
    });
    void stub.call("editText", "a");
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(ended).toHaveBeenCalledWith(OFFLINE);
    expect(called).toEqual([]);
  });
});

describe("a draft through Copilot (6.37c)", () => {
  const drafting = async (stub: ReturnType<typeof stubSession>) => {
    const ended = vi.fn();
    void copilotDraft(
      stub.copilot,
      "model-a",
      { kind: "rewrite", how: "shorter", text: "We bake every day." },
      new AbortController().signal,
    ).then(ended);
    await vi.advanceTimersByTimeAsync(0);
    return ended;
  };

  it("has two minutes in all", async () => {
    const stub = stubSession();
    const ended = await drafting(stub);
    await stub.say("assistant.turn_start");
    await vi.advanceTimersByTimeAsync(2 * MINUTE - 1);
    expect(ended).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(ended).toHaveBeenCalledWith({ status: "offline" });
  });

  it("is an answer that comes whole", async () => {
    const stub = stubSession();
    const ended = await drafting(stub);
    await stub.say("assistant.turn_start");
    await stub.say("assistant.message", { messageId: "a", content: "We bake daily." });
    stub.finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(ended).toHaveBeenCalledWith({ status: "ok", text: "We bake daily.", costUsd: null });
  });

  it("has each text of an answer in several messages once", async () => {
    const stub = stubSession();
    const ended = await drafting(stub);
    await stub.say("assistant.turn_start");
    const parts = ["We bake ", "daily."];
    for (const [index, deltaContent] of parts.entries()) {
      await stub.say("assistant.message_delta", { messageId: `part-${index}`, deltaContent });
    }
    for (const [chunkIndex, content] of parts.entries()) {
      const messageId = `part-${chunkIndex}`;
      await stub.say("assistant.message", { messageId, content, chunkIndex, chunkCount: 2 });
    }
    stub.finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(ended).toHaveBeenCalledWith({ status: "ok", text: "We bake daily.", costUsd: null });
  });

  it("is what there is of one that ran on", async () => {
    const stub = stubSession();
    const ended = await drafting(stub);
    await stub.say("assistant.turn_start");
    await stub.say("assistant.message_delta", { deltaContent: "We bake da" });
    await stub.say("assistant.usage", { finishReason: "length" });
    expect(ended).toHaveBeenCalledWith({ status: "ok", text: "We bake da", costUsd: null });
  });
});
