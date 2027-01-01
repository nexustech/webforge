import { COMPONENT_CONTRACT } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { createAiDrafts, type PassedDraft } from "./ai-drafts.js";

const passed = (source: string): PassedDraft => ({
  draft: {
    source,
    contract: COMPONENT_CONTRACT,
    descriptor: { label: "Card", place: "section", fields: {}, defaults: {} },
  },
  warnings: [],
});

describe("what may be drawn though nobody has kept it (#2170)", () => {
  it("is an AI's very code that passed the check, in either order", () => {
    const drafts = createAiDrafts();
    const note = drafts.opening();
    drafts.sent("a");
    expect(drafts.of("a")).toBeUndefined();
    note(passed("a"));
    expect(drafts.of("a")).toEqual(passed("a"));
    note(passed("b"));
    expect(drafts.of("b")).toBeUndefined();
    drafts.sent("b");
    expect(drafts.of("b")).toEqual(passed("b"));
    expect(drafts.of("b ")).toBeUndefined();
  });

  it("is nothing once cleared, and a check from before adds nothing", () => {
    const drafts = createAiDrafts();
    const late = drafts.opening();
    drafts.sent("a");
    late(passed("a"));
    drafts.clear();
    expect(drafts.of("a")).toBeUndefined();
    drafts.sent("a");
    late(passed("a"));
    expect(drafts.of("a")).toBeUndefined();
  });
});
