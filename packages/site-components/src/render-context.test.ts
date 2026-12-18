import { describe, expect, it } from "vitest";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";

describe("EDITOR_RENDER_CONTEXT", () => {
  it("the editor context has no navigation, dead links and no images", () => {
    expect(EDITOR_RENDER_CONTEXT.navigation).toEqual([]);
    expect(EDITOR_RENDER_CONTEXT.link("about")).toBe("#");
    expect(EDITOR_RENDER_CONTEXT.image("hero")).toBeNull();
  });
});
