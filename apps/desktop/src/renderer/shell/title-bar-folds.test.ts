import { describe, expect, it } from "vitest";
import { TITLE_BAR_FOLDS, WORDS_FROM } from "./title-bar-folds.js";

describe.each(["simple", "advanced"] as const)(
  "the title bar's folds in %s mode (#2475)",
  (level) => {
    const folds = Object.entries(TITLE_BAR_FOLDS[level]);

    it("fold at the width each says: Tailwind reads the class, and people the number", () => {
      for (const [name, fold] of folds) {
        const { from, ...classes } = fold;
        const widths = Object.values<string>(classes).flatMap((each) =>
          [...each.matchAll(/@min-\[(\d+)px\]/g)].map((match) => Number(match[1])),
        );
        // The Panels menu goes by the buttons' width too, which it stands in for.
        const expected =
          name === "panelsMenu" ? [from, TITLE_BAR_FOLDS[level].panelButtons.from] : [from];
        expect(new Set(widths), name).toEqual(new Set(expected.filter((width) => width > 0)));
      }
    });

    it("are listed in the order they give way, and Site Check's tips go with Preview's words", () => {
      const widths = folds.map(([, fold]) => fold.from);
      expect(widths).toEqual(widths.toSorted((a, b) => b - a));
      expect(TITLE_BAR_FOLDS[level].words.from).toBe(WORDS_FROM);
    });
  },
);

it("keeps the menus' titles in the window the app opens at, and one unfolds at a time (#2475)", () => {
  // 1280 px less Windows' controls and the bar's padding.
  for (const { menus } of Object.values(TITLE_BAR_FOLDS))
    expect(menus.from).toBeLessThan(1139 - 30);
  const { phoneCue, advancedMark, newAndOpen, menus, words } = TITLE_BAR_FOLDS.advanced;
  const widths = [phoneCue, advancedMark, newAndOpen, menus, words].map((fold) => fold.from);
  expect(new Set(widths).size).toBe(widths.length);
});
