import { type Ground, type Oklch, parseTextOn, sameJson, type ThemeTokens } from "@webforge/model";
import {
  AA_TEXT,
  contrastOn,
  drawnColor,
  resolveColorRef,
  type SeenBehind,
  seenBehind,
  THEME_PRESETS,
  textOnGround,
} from "@webforge/themes";
import { beforeAll, describe, expect, it } from "vitest";
import BEFORE from "./text-sweep.before.json" with { type: "json" };
import { notAsChosen, STATES, sameTexts, sweep } from "./text-sweep.test-helper.js";

// Text on every combination of a section's colours, an element's in it and where the pointer is, in
// every theme (#3017). Each colour alone was tested when the merge review of the first version found
// 180 combinations that read before and no longer did.
//
// `text-sweep.before.json` has the text's colour in each as it was before #3017 (`main` at
// 204b5590d): one, or one for each of STATES; where it isn't listed, it's the page's. It's how the
// text was, so it's never written again: a combination that's added is worked out from that commit.
// A Text colour chosen on a Hero isn't in it, as that reaches its words since #3076 (`notAsChosen`).

const before: Readonly<Record<string, string>> = BEFORE;

/** Finds the contrast of a text on a ground in `theme`, each worked out once. */
function reading(theme: ThemeTokens, palette: SeenBehind["palette"]) {
  const grounds = new Map<string, readonly Oklch[]>();
  const texts = new Map<string, Oklch>();
  const kept = <T>(all: Map<string, T>, key: string, give: () => T | undefined): T => {
    const has = all.get(key) ?? give();
    if (has === undefined) throw new Error(`No colour for ${key} in ${theme.preset}`);
    all.set(key, has);
    return has;
  };
  return (text: string, ground: Ground) => {
    const colours = kept(grounds, JSON.stringify(ground), () =>
      seenBehind(theme, ground, palette)?.colours.map(drawnColor),
    );
    const colour = kept(texts, text, () => {
      const named = parseTextOn(text);
      const shown =
        named === undefined
          ? resolveColorRef(theme, text, "mark", palette)?.color
          : textOnGround(theme, named, palette);
      return shown && drawnColor(shown);
    });
    return { ratio: contrastOn({ colours }, colour), colours: colours.length };
  };
}

describe("text on each combination of colours, as its classes give it", () => {
  let all: ReturnType<typeof sweep> = [];
  beforeAll(() => {
    all = sweep();
  });

  it("has every combination in the stored list that it draws", () => {
    const drawn = new Set(all.map(({ name }) => name));
    expect(drawn.size).toBe(all.length);
    expect(Object.keys(before).filter((name) => !drawn.has(name))).toEqual([]);
  });

  it("is the same in a box with no colours, and on each device whatever the others have", () => {
    const texts = new Map(all.map(({ name, text }) => [name, text]));
    const others = sameTexts();
    expect(others.length).toBeGreaterThan(2000);
    expect(others.filter(({ name, text }) => !sameJson(texts.get(name), text))).toEqual([]);
  });

  it("is the Text colour chosen on its section, whatever's on or round it", () => {
    expect(notAsChosen()).toEqual([]);
  });

  it.each(THEME_PRESETS.map((theme) => [theme.preset, theme] as const))(
    "reads in %s wherever it did before, and on any one colour",
    (_, theme) => {
      const read = { colors: reading(theme, "colors"), inverse: reading(theme, "inverse") };
      const worse: string[] = [];
      for (const { name, palette, text, ground } of all) {
        const had = (before[name] ?? "base-content").split(" ");
        for (const [at, state] of STATES.entries()) {
          const now = read[palette](text[state], ground[state]);
          const was = read[palette](had[at] ?? had[0] ?? "", ground[state]);
          const least = now.colours === 1 ? AA_TEXT : Math.min(was.ratio, AA_TEXT);
          if (now.ratio < least) {
            worse.push(`${name}, ${state}: ${was.ratio.toFixed(2)} to ${now.ratio.toFixed(2)}`);
          }
        }
      }
      expect(worse).toEqual([]);
    },
  );
});
