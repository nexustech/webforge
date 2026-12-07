import { describe, expect, it } from "vitest";
import { captureWindows } from "./capture-windows.js";

describe("captureWindows (#1561)", () => {
  it("tells a window a page is drawn in from any other", () => {
    const drawing = {};
    const editor = {};
    captureWindows.add(drawing);
    expect(captureWindows.is(drawing)).toBe(true);
    expect(captureWindows.is(editor)).toBe(false);
    expect(captureWindows.is(undefined)).toBe(false);
  });
});
