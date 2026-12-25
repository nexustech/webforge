import { describe, expect, it, vi } from "vitest";
import type { ToolClient, ToolEvent } from "./assistant-calls.js";
import { CHECK_TOOL } from "./assistant-check.js";
import { ASK_TOOL } from "./assistant-question.js";
import { SUGGEST_TOOL, SUGGESTED, SUGGESTED_WITHOUT_WORDS } from "./assistant-suggest.js";
import type { ChatToolCall } from "./chat-client.js";
import { REPLY_CAPS, type ReplyRequest, startReply } from "./reply-rules.js";

/** A tool call as a model asks for it. */
const call = (name: string, args: unknown = {}, id = `${name}-1`): ChatToolCall => ({
  id,
  type: "function",
  function: { name, arguments: JSON.stringify(args) },
});

const QUESTION = { topic: "colours", question: "Which colour?", answers: ["Blue", "Green"] };
const SUGGESTIONS = { suggestions: ["Add your hours", "Change the photo"] };

/** A site whose `updateFields` changes the home page, read by `outline` and checked by Site Check. */
async function started(more: Partial<ReplyRequest> = {}) {
  const asked: string[] = [];
  const events: ToolEvent[] = [];
  let entries = 0;
  const answers: Record<string, () => unknown> = {
    outline: () => ({ status: "done" }),
    updateFields: () => ({
      status: "done",
      label: "Edited Hero text",
      entryId: `h${++entries}`,
      target: { pageId: "home" },
    }),
    [CHECK_TOOL]: () => ({ status: "done", data: { found: [] } }),
  };
  const tools = {
    listTools: vi.fn(async () => ({
      tools: Object.keys(answers).map((name) => ({ name, inputSchema: { type: "object" } })),
    })),
    callTool: vi.fn(async ({ name }: { name: string }) => {
      asked.push(name);
      return { content: [{ type: "text", text: JSON.stringify(answers[name]?.()) }] };
    }),
  } as unknown as ToolClient;
  const start = await startReply({
    tools,
    earlier: [],
    message: "Make it shorter",
    selection: {},
    signal: new AbortController().signal,
    stillOpen: () => true,
    addCost: async () => false,
    counted: async () => undefined,
    onText: () => undefined,
    onTool: (event) => events.push(event),
    ask: async () => ({ answer: "Blue" }),
    ...more,
  });
  if (start.status !== "started") throw new Error("The reply didn't start.");
  return { run: start.run, asked, events };
}

// Whatever engine makes the model calls, these hold (6.37a): asked here as an engine asks them,
// with calls that came together, and no model.
describe("the rules of a reply, for any engine (6.37a)", () => {
  it("runs none of the calls made beside a question, once it's answered", async () => {
    const { run, asked } = await started();
    const calls = [call("outline"), call(ASK_TOOL, QUESTION), call("updateFields")];
    const answer = run.answering("", calls);
    const [read, question, change] = [
      await answer(calls[0]!),
      await answer(calls[1]!),
      await answer(calls[2]!),
    ];
    expect(read).toMatchObject({ status: "answered" });
    expect(question).toMatchObject({ text: JSON.stringify({ status: "done", answer: "Blue" }) });
    expect(change).toMatchObject({ text: expect.stringContaining('"not-run"') });
    expect(asked).toEqual(["outline"]);
    // The next model call's calls were chosen with the answer: they run.
    const next = call("updateFields");
    await run.answering("", [next])(next);
    expect(asked).toEqual(["outline", "updateFields"]);
  });

  it("ends the reply at suggestions only with words, and with no other call beside them", async () => {
    const suggest = call(SUGGEST_TOOL, SUGGESTIONS);
    const { run } = await started();
    const change = call("updateFields");
    await run.answering("", [change])(change);

    // Without words the model is asked for them; beside another call the reply goes on.
    const wordless = await run.answering(" ", [suggest])(suggest);
    expect(wordless).toEqual({ status: "answered", text: SUGGESTED_WITHOUT_WORDS });
    const beside = await run.answering("Done.", [suggest, call("outline")])(suggest);
    expect(beside).toEqual({ status: "answered", text: SUGGESTED });

    // Asked twice in one model call, the reply ends with the last, and keeps the last's.
    const again = call(SUGGEST_TOOL, { suggestions: ["Add a map"] }, "again");
    const closing = run.answering("Done.", [suggest, again]);
    expect(await closing(suggest)).toEqual({ status: "answered", text: SUGGESTED });
    expect(await closing(again)).toMatchObject({
      text: SUGGESTED,
      ends: { status: "done", stop: "end", suggestions: ["Add a map"] },
    });
  });

  it("ends the reply at the call past the cap, with suggestions not counted", async () => {
    const { run, asked } = await started();
    const calls = [
      call(SUGGEST_TOOL, SUGGESTIONS),
      ...Array.from({ length: REPLY_CAPS.toolCalls + 1 }, (_, n) => call("outline", {}, `c${n}`)),
    ];
    const answer = run.answering("", calls);
    const answers = [];
    for (const each of calls) answers.push(await answer(each));
    expect(answers.slice(0, -1).every((each) => each.status === "answered")).toBe(true);
    expect(answers.at(-1)).toMatchObject({ status: "ended", outcome: { stop: "tool-cap" } });
    expect(asked).toHaveLength(REPLY_CAPS.toolCalls);
  });

  it("ends the reply before the model call past the cap", async () => {
    const { run } = await started();
    for (let n = 0; n < REPLY_CAPS.modelCalls; n++) expect(run.starting()).toBeUndefined();
    expect(run.starting()).toMatchObject({ stop: "model-call-cap" });
  });

  it("checks the site once after changes, and not when nothing changed", async () => {
    const { run, asked } = await started();
    const read = call("outline");
    await run.answering("", [read])(read);
    expect(await run.check()).toBeUndefined();

    const change = call("updateFields");
    await run.answering("", [change])(change);
    const checked = await run.check();
    expect(checked).toMatchObject({ status: "checked", text: expect.stringContaining("home") });
    expect(await run.check()).toBeUndefined();
    expect(asked).toEqual(["outline", "updateFields", CHECK_TOOL]);
  });

  it("answers no call, and starts no model call, once Stop came or the site closed", async () => {
    const stop = new AbortController();
    const change = call("updateFields");
    const { run, asked } = await started({ signal: stop.signal });
    stop.abort();
    expect(run.starting()).toMatchObject({ stop: "stopped" });
    expect(await run.answering("", [change])(change)).toMatchObject({
      status: "ended",
      outcome: { stop: "stopped" },
    });
    expect(asked).toEqual([]);

    const closed = await started({ stillOpen: () => false });
    expect(closed.run.starting()).toMatchObject({ status: "failed", error: "no-site" });
    expect(await closed.run.answering("", [change])(change)).toMatchObject({
      status: "ended",
      outcome: { error: "no-site" },
    });
    expect(closed.asked).toEqual([]);
  });
});
