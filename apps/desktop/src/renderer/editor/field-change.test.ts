import { describe, expect, it, vi } from "vitest";
import { sessionWith } from "../testing/fixtures.js";
import { currentPage } from "./editor-session.js";
import { changeField } from "./field-change.js";

describe("changeField", () => {
  const labels = (session: ReturnType<typeof sessionWith>) =>
    session.history.entries().map((entry) => entry.label);
  const padding = (session: ReturnType<typeof sessionWith>) =>
    currentPage(session)?.doc.content[0]?.props.padding;

  it("sets one field as one step, named as the Edit panel names it", () => {
    const session = sessionWith();
    const flush = vi.fn();

    changeField(session, flush, "section-1", "padding", { top: "l" });

    expect(labels(session)).toEqual(["Changed Section space inside"]);
    expect(padding(session)).toEqual({ top: "l" });
    expect(flush).toHaveBeenCalledOnce();
  });

  it("writes nothing the field doesn't take (anti-pattern 4)", () => {
    const session = sessionWith();
    const before = padding(session);

    changeField(session, () => {}, "section-1", "padding", { top: "huge" });
    changeField(session, () => {}, "section-1", "padding", "medium");

    expect(labels(session)).toEqual([]);
    expect(padding(session)).toEqual(before);
  });

  it("makes no step for the value the field has, or an element that has gone", () => {
    const session = sessionWith();
    changeField(session, () => {}, "section-1", "padding", { top: "l" });

    changeField(session, () => {}, "section-1", "padding", { top: "l" });
    changeField(session, () => {}, "gone", "padding", { top: "s" });

    expect(labels(session)).toEqual(["Changed Section space inside"]);
  });
});
