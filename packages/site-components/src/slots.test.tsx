import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { slotComponent } from "./slots.js";

describe("slotComponent", () => {
  it("slotComponent returns the slot or an empty one", () => {
    const Slot = () => <i>slot</i>;
    const props = { id: "x", values: {}, slots: { content: Slot }, context: EDITOR_RENDER_CONTEXT };
    const Missing = slotComponent(props, "other");

    expect(slotComponent(props, "content")).toBe(Slot);
    expect(renderToStaticMarkup(<Missing />)).toBe("");
  });
});
