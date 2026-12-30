import { describe, expect, it, vi } from "vitest";
import type { AssistantEvent } from "../../shared/ipc/assistant.js";
import { createAssistantHeld, type Holding } from "./assistant-held.js";
import { applyHeld } from "./assistant-held-apply.js";

const PROJECT = "3f1b7c9e-0000-4000-8000-000000000001";

/** Held changes where both `first` and `second` are openings of the same site. */
function setUp(replying = false) {
  const events: AssistantEvent[] = [];
  const replies = {
    replyingIn: vi.fn(() => replying),
    turnOf: vi.fn(() => undefined),
    settled: vi.fn(() => undefined),
    told: vi.fn(() => []),
    safetyFirst: vi.fn(async () => undefined),
  };
  // Connecting is applying: a test that gets this far applied what it shouldn't have.
  const connectTools = vi.fn(async () => {
    throw new Error("connected to the tools to apply");
  });
  const held = createAssistantHeld({
    projectOf: (session) => (session === "first" || session === "second" ? PROJECT : undefined),
    emit: (event) => events.push(event),
    connectTools,
    replies,
  });
  return { held, events, replies, connectTools };
}

/** Reply `replyId`'s held changes, made in `session`: which calls doesn't matter here. */
const holding = (replyId: string, session: string): Holding => ({ replyId, session, calls: [] });

/** The one event a discarded holding's card is told. */
const discarded = (session: string, replyId: string) => ({
  session,
  type: "held",
  replyId,
  state: "discarded",
  steps: [],
  refused: [],
});

describe("the assistant's held changes (6.9e, #2004)", () => {
  it("discards another opening's held changes, telling its card once", async () => {
    const { held, events, replies } = setUp();
    held.hold(PROJECT, holding("reply-1", "first"));
    expect(held.dropStale("second")).toBe(PROJECT);
    expect(events).toEqual([discarded("second", "reply-1")]);
    expect(replies.settled).toHaveBeenCalledWith(PROJECT, "reply-1");
    // Gone: nothing to apply, and nothing told again.
    expect(await held.applyHeld("second", "reply-1")).toEqual({ status: "nothing-held" });
    expect(events).toHaveLength(1);
  });

  it("keeps its own opening's held changes, and tells the last reply's card when replaced", () => {
    const { held, events } = setUp();
    held.hold(PROJECT, holding("reply-1", "first"));
    held.dropStale("first");
    expect(events).toEqual([]);
    held.replace(PROJECT);
    expect(events).toEqual([discarded("first", "reply-1")]);
  });

  it("applies nothing while a reply is under way for the site", async () => {
    const { held, connectTools } = setUp(true);
    held.hold(PROJECT, holding("reply-1", "first"));
    await expect(held.applyHeld("first", "reply-1")).resolves.toEqual({ status: "busy" });
    expect(connectTools).not.toHaveBeenCalled();
    expect(held.applying(PROJECT)).toBe(false);
  });

  it("answers with an error only when none of the changes was made (#3085)", async () => {
    // The panel says "Try again", which would make again what was made before an error.
    const { held, events } = setUp();
    held.hold(PROJECT, holding("reply-1", "first"));
    await expect(held.applyHeld("first", "reply-1")).rejects.toThrow("connected to the tools");
    expect(events).toEqual([]);
    expect(held.applying(PROJECT)).toBe(false);

    // Connected, a tool that throws is a change refused, never an error of the whole.
    const callTool = vi.fn(async () => {
      throw new Error("The window didn't answer");
    });
    const change = { label: "AI (Assistant): Edited Hero title" };
    const applied = await applyHeld(
      { callTool, listTools: vi.fn() },
      [{ name: "setProps", input: {}, change }],
      () => true,
    );
    expect(applied).toEqual({ steps: [], refused: [change] });
  });
});
