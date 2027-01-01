import { COMPONENT_CONTRACT, type ComponentDraft } from "@webforge/model";
import { describe, expect, it, vi } from "vitest";
import type { ComponentCompiler } from "../component-compiler.js";
import { createTurns } from "../in-turn.js";
import type { DrawJob, DrawOutcome, ViewEnd } from "./component-view.js";
import { createDraftDrawing } from "./draft-drawing.js";

const descriptor: ComponentDraft["descriptor"] = {
  label: "Card",
  place: "section",
  fields: { title: { kind: "text", label: "Title" } },
  defaults: { title: "Hello" },
};
const draft: ComponentDraft = { source: "card", contract: COMPONENT_CONTRACT, descriptor };
const drawn: DrawOutcome = { status: "drawn", html: "<p>Card</p>", descriptor };
const NEVER = new AbortController().signal;

type Compiled = Awaited<ReturnType<ComponentCompiler["compile"]>>;

/** The drawing with a compiler and views that answer as they're told; `hang` leaves a view to its end. */
function setUp(
  outcome: DrawOutcome | "hang" = drawn,
  compiled: Compiled = { type: "component-compiled", code: "code" },
) {
  const jobs: DrawJob[] = [];
  const end = vi.fn();
  const state = { mayStart: true };
  const makeView = vi.fn(() => {
    const ended = Promise.withResolvers<DrawOutcome>();
    end.mockImplementation(() => ended.resolve({ status: "lost", end: "ended" }));
    return {
      draw: async (job: DrawJob) => {
        jobs.push(job);
        return outcome === "hang" ? ended.promise : outcome;
      },
      end,
    };
  });
  const inTurn = createTurns();
  const drawing = createDraftDrawing({
    compiler: { compile: async () => compiled },
    makeView,
    mayStart: () => state.mayStart,
    inTurn,
  });
  return { ...drawing, jobs, end, makeView, inTurn, state };
}

describe("drawing an AI's component before its code is kept (#2170)", () => {
  it("draws it with the values it's given, in a view that ends after", async () => {
    const { draw, jobs, end } = setUp();
    expect(await draw(draft, { title: "Hours" }, NEVER)).toEqual({
      status: "drawn",
      html: "<p>Card</p>",
    });
    expect(jobs).toMatchObject([{ code: "code", values: { title: "Hours" } }]);
    expect(end).toHaveBeenCalledOnce();
  });

  it("refuses a drawing of one that says something else of itself than it did to its check", async () => {
    const { draw } = setUp({ ...drawn, descriptor: { ...descriptor, label: "Other" } });
    expect(await draw(draft, {}, NEVER)).toEqual({ status: "failed", reason: "definition" });
  });

  it.each<[ViewEnd, string]>([
    ["start", "start"],
    ["ended", "closed"],
    ["timeout", "failing"],
    ["memory", "failing"],
    ["crash", "failing"],
    ["broken", "failing"],
    ["main-memory", "unknown"],
  ])("says why there's none when its view has gone: %s", async (end, reason) => {
    const { draw } = setUp({ status: "lost", end });
    expect(await draw(draft, {}, NEVER)).toEqual({ status: "failed", reason });
  });

  it("gives the draw's own reason, and the compiler's", async () => {
    expect(await setUp({ status: "failed", reason: "threw" }).draw(draft, {}, NEVER)).toEqual({
      status: "failed",
      reason: "threw",
    });
    const stuck = setUp(drawn, { type: "component-failed", reason: "start" });
    expect(await stuck.draw(draft, {}, NEVER)).toEqual({ status: "failed", reason: "start" });
    expect(stuck.makeView).not.toHaveBeenCalled();
  });

  it("is closed by its cancel, by stop, and where no view may start", async () => {
    const closed = { status: "failed", reason: "closed" };
    const cancelled = setUp("hang");
    const cancel = new AbortController();
    const first = cancelled.draw(draft, {}, cancel.signal);
    await vi.waitFor(() => expect(cancelled.jobs).toHaveLength(1));
    cancel.abort();
    expect(await first).toEqual(closed);

    const stopped = setUp("hang");
    const second = stopped.draw(draft, {}, NEVER);
    await vi.waitFor(() => expect(stopped.jobs).toHaveLength(1));
    stopped.stop();
    expect(await second).toEqual(closed);

    const quitting = setUp();
    quitting.state.mayStart = false;
    expect(await quitting.draw(draft, {}, NEVER)).toEqual(closed);
    expect(quitting.makeView).not.toHaveBeenCalled();
  });

  it("waits for the check's turn, so the two never have a view each", async () => {
    const { draw, inTurn, makeView } = setUp();
    const check = Promise.withResolvers<void>();
    const checking = inTurn(() => check.promise, { signal: NEVER, answer: () => undefined });
    const drawing = draw(draft, {}, NEVER);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(makeView).not.toHaveBeenCalled();
    check.resolve();
    await checking;
    expect(await drawing).toMatchObject({ status: "drawn" });
  });
});
