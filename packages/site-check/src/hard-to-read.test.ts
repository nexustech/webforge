import type { TextOn } from "@webforge/model";
import type * as Themes from "@webforge/themes";
import { resolveTextColour, themePreset } from "@webforge/themes";
import { expect, it, vi } from "vitest";
import { measuredOnce } from "./hard-to-read.js";

vi.mock("@webforge/themes", async (original) => {
  const actual = await original<typeof Themes>();
  return { ...actual, resolveTextColour: vi.fn(actual.resolveTextColour) };
});

it("measures each text on each ground once for a check (#3017)", () => {
  const studio = themePreset("studio");
  if (studio === undefined) throw new Error("no studio preset");
  const measured = measuredOnce(studio);
  const on = (ground: Partial<TextOn>, palette: "colors" | "inverse" = "colors") =>
    measured({ text: "base-content", on: "base-100", by: "background", ...ground, palette });
  const first = on({ on: "primary/20", behind: { on: "base-100" } });
  expect(first?.ratio).toBeGreaterThan(4.5);
  expect(on({ on: "primary/20", behind: { on: "base-100" } })).toBe(first);
  // Nor again where it can't be known.
  for (let at = 0; at < 3; at++) {
    expect(on({ on: "primary/20", behind: "picture" })).toBeUndefined();
  }
  expect(resolveTextColour).toHaveBeenCalledTimes(2);
  // Another text, ground or palette is another answer.
  const ratios = [
    first,
    on({ on: "primary/20", behind: { on: "neutral" } }),
    on({ on: "primary/20", behind: { on: "base-100" } }, "inverse"),
    on({ text: "primary", on: "primary/20", behind: { on: "base-100" } }),
  ].map((each) => each?.ratio);
  expect(new Set(ratios).size).toBe(4);
});
