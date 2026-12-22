import { getEventListeners } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { callTool, type ToolClient } from "./assistant-calls.js";

const BUSY = { status: "busy", message: "The person is editing." };
const DONE = { status: "done", label: "Edited text" };

/** A tool layer that answers each call with the next of `answers`, as 4.9's server words it. */
function toolsAnswering(answers: readonly unknown[], whenAsked: () => void = () => undefined) {
  let asked = 0;
  const callTool = vi.fn(async () => {
    whenAsked();
    const answer = answers[Math.min(asked, answers.length - 1)];
    asked += 1;
    return { content: [{ type: "text", text: JSON.stringify(answer) }] };
  });
  // As the loop's tests fake it: the SDK's result type is wider than these answers need.
  const tools: ToolClient = {
    callTool: callTool as unknown as ToolClient["callTool"],
    listTools: vi.fn(async () => ({ tools: [] })),
  };
  return { tools, callTool };
}

const ARGS = JSON.stringify({ nodeId: "hero" });

describe("a tool call the person's editing held up (§6.2, #2557)", () => {
  it("asks once more after a pause, leaving no listener on the reply's Stop", async () => {
    const stop = new AbortController();
    const { tools, callTool: asked } = toolsAnswering([BUSY, DONE]);
    const result = await callTool({ tools, signal: stop.signal, busyRetryMs: 1 }, "editText", ARGS);

    expect(result.state).toBe("done");
    expect(asked).toHaveBeenCalledTimes(2);
    expect(getEventListeners(stop.signal, "abort")).toHaveLength(0);
  });

  it("ends its pause when the reply is stopped, asking no more", async () => {
    const stop = new AbortController();
    const { tools, callTool: asked } = toolsAnswering([BUSY, DONE]);
    const calling = callTool({ tools, signal: stop.signal, busyRetryMs: 60_000 }, "editText", ARGS);
    await vi.waitFor(() => expect(getEventListeners(stop.signal, "abort")).toHaveLength(1));
    stop.abort();
    const result = await calling;

    expect(result.state).toBe("busy");
    expect(asked).toHaveBeenCalledOnce();
    expect(getEventListeners(stop.signal, "abort")).toHaveLength(0);
  });

  it("doesn't pause when the reply was stopped while the tool answered", async () => {
    const stop = new AbortController();
    const { tools, callTool: asked } = toolsAnswering([BUSY, DONE], () => stop.abort());
    const result = await callTool(
      { tools, signal: stop.signal, busyRetryMs: 60_000 },
      "editText",
      ARGS,
    );

    expect(result.state).toBe("busy");
    expect(asked).toHaveBeenCalledOnce();
    expect(getEventListeners(stop.signal, "abort")).toHaveLength(0);
  });
});
