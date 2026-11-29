import { describe, expect, it } from "vitest";
import { notTitleCase } from "./title-case.js";

describe("notTitleCase (T5, #1457)", () => {
  it("passes T5's own examples, and names with a placeholder or a note after a colon", () => {
    for (const label of [
      "Move Up",
      "Save as Shared Section…",
      "Add AI App",
      "Leave Off the Website",
      "Zoom In Interface",
      "Split into Two Elements",
      "Non-Breaking Space",
      "Copy: hold while dragging",
      "Style This {kind}…",
      "Paste as Linked Copy",
      "Show or Hide Left Panels",
      "Of Mice and Men",
      "What It Comes To",
    ]) {
      expect(notTitleCase(label), label).toBeUndefined();
    }
  });

  it("gives the first word in lower case that isn't a joining word inside the name", () => {
    expect(notTitleCase("Save now")).toBe("now");
    expect(notTitleCase("Cancel a drag")).toBe("drag");
    expect(notTitleCase("the Theme")).toBe("the");
    expect(notTitleCase("Open or close a layer: anywhere")).toBe("close");
  });
});
