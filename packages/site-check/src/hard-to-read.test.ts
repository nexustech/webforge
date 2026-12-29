import type { NodeDoc, TextOn } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import type * as Themes from "@webforge/themes";
import { contrastRatio, drawnColor, resolveTextColour, themePreset } from "@webforge/themes";
import { expect, it, vi } from "vitest";
import { hardToRead, measuredOnce } from "./hard-to-read.js";

vi.mock("@webforge/themes", async (original) => {
  const actual = await original<typeof Themes>();
  return { ...actual, resolveTextColour: vi.fn(actual.resolveTextColour) };
});

it("measures colours as a screen draws them (#3017)", () => {
  const studio = themePreset("studio");
  if (studio === undefined) throw new Error("no studio preset");
  // A green no screen has: drawn, it's another.
  const green = { l: 0.6, c: 0.37, h: 150 };
  const theme = { ...studio, colors: { ...studio.colors, primary: green } };
  const white = { l: 1, c: 0, h: 0 };
  const shown = contrastRatio(drawnColor(green), white);
  expect(contrastRatio(green, white)).not.toBeCloseTo(shown, 2);
  const measured = measuredOnce(theme);
  const of = (text: string, on: string) =>
    measured({ text, on, by: "background", palette: "colors" })?.ratio;
  expect(of("primary", "[#ffffff]")).toBeCloseTo(shown, 2);
  expect(of("[#ffffff]", "primary")).toBeCloseTo(shown, 2);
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

const facts = {
  componentOf: (type: string) => CATALOGUE[type],
  valuesOf: ({ props }: NodeDoc) => props,
};

it("holds an Icon that follows its Background to a drawing's 3:1, and says it's one (#3009)", () => {
  const studio = themePreset("studio");
  if (studio === undefined) throw new Error("no studio preset");
  const icon = testNode("Icon", "icon", {});
  const words = testNode("Text", "text", { text: "<p>Fresh</p>" });
  const found = (own: Readonly<Record<string, unknown>>, node: NodeDoc) => {
    const holder = testNode("Columns", "columns", own);
    return hardToRead(
      studio,
      [testNode("Section", "s", { lookColor: "[#ffffff]" }), holder, node],
      facts,
    );
  };
  // White on the first is 3.45:1, and on the second 1.9:1.
  const [grey, pale] = ["[#8a8a8a]", "[#bbbbbb]"].map((lookBackground) => ({ lookBackground }));
  expect(found(grey ?? {}, words)).toMatchObject([{ needed: 4.5, graphic: false }]);
  expect(found(grey ?? {}, icon)).toEqual([]);
  expect(found(pale ?? {}, icon)).toMatchObject([
    { field: "lookBackground", needed: 3, graphic: true, suggested: undefined },
  ]);
});
