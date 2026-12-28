import type { Ground, ThemeTokens } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { AA_TEXT, contrastRatio, hexOf, hexToOklch, inverseColors } from "./colors.js";
import { contrastOn, readableTextColour, seenBehind } from "./ground-colours.js";
import { themePreset } from "./presets.js";

// What the names of a ground look like (#3026). That they are what a browser draws is
// e2e/export/text-there.spec.ts's.

const named = (name: string): ThemeTokens => {
  const theme = themePreset(name);
  if (theme === undefined) throw new Error(`No theme is called ${name}`);
  return theme;
};
const studio = named("studio");
const themeWith = (rhythm: "plain" | "alternating", style: ThemeTokens["cards"]["style"]) => ({
  ...studio,
  sections: { rhythm },
  cards: { ...studio.cards, style },
});

const seen = (ground: Ground, palette: "colors" | "inverse" = "colors", theme = studio) =>
  seenBehind(theme, ground, palette)?.colours;

describe("the colours seen behind something", () => {
  it("are a solid colour's in its palette, and both ends of a gradient", () => {
    expect(seen({ on: "primary" })).toEqual([studio.colors.primary]);
    expect(seen({ on: "primary" }, "inverse")).toEqual([inverseColors(studio).primary]);
    expect(seen({ on: "primary", to: "accent" })).toEqual([
      studio.colors.primary,
      studio.colors.accent,
    ]);
  });

  it("are a see-through one laid over what's behind it, down to the first solid", () => {
    const white: Ground = { on: "[#ffffff]" };
    const fifth: Ground = { on: "[#000000]/20", behind: white };
    expect(seen(fifth)?.map(hexOf)).toEqual(["#cccccc"]);
    // A fifth of black again on that grey.
    expect(seen({ on: "[#000000]/20", behind: fifth })?.map(hexOf)).toEqual(["#a3a3a3"]);
    // A gradient's see-through end, over each end of another.
    const behind: Ground = { on: "[#ffffff]", to: "[#000000]" };
    expect(seen({ on: "[#000000]/20", to: "[#ff0000]", behind })?.map(hexOf)).toEqual([
      "#cccccc",
      "#000000",
      "#ff0000",
    ]);
  });

  it("are the page's behind a Reversed section, and the other way round", () => {
    const page = studio.colors["base-100"];
    const reversed = inverseColors(studio)["base-100"];
    const faint: Ground = { on: "[#808080]/5", behind: "otherPalette" };
    const near = (one = page, other = page) => Math.abs(one.l - other.l) < 0.06;
    expect(near(seen(faint, "inverse")?.[0], page)).toBe(true);
    expect(near(seen(faint, "colors")?.[0], reversed)).toBe(true);
  });

  it("can't be known over a picture, at any strength, or for a colour the theme has lost", () => {
    expect(seen({ on: "base-100/80", behind: "picture" })).toBeUndefined();
    expect(seen({ on: "accent/20", behind: { on: "neutral/60", behind: "picture" } })).toBe(
      undefined,
    );
    expect(seen({ on: "own-gone" })).toBeUndefined();
    // The picture itself, under no overlay.
    expect(seen({ on: "base-100/0", behind: "picture" })).toBeUndefined();
  });

  it("are the surface the theme gives a stripe and a card in its style", () => {
    const surfaceOf = (theme: ThemeTokens, surface: NonNullable<Ground["surface"]>) => {
      const [colour] = seen({ on: "base-100", surface }, "colors", theme) ?? [];
      return (["base-100", "base-200"] as const).find((role) => theme.colors[role] === colour);
    };
    const rows = [
      ["plain", "flat", "base-100", "base-200", "base-200"],
      ["plain", "outlined", "base-100", "base-100", "base-100"],
      ["alternating", "flat", "base-200", "base-200", "base-100"],
      ["alternating", "raised", "base-200", "base-100", "base-100"],
    ] as const;
    for (const [rhythm, style, ...expected] of rows) {
      const theme = themeWith(rhythm, style);
      const drawn = (["stripe", "card", "stripedCard"] as const).map((each) =>
        surfaceOf(theme, each),
      );
      expect(drawn, `${rhythm}, ${style}`).toEqual(expected);
    }
  });
});

describe("text on them", () => {
  const { colors } = studio;

  it("is measured where it's hardest to read, as faded as it is", () => {
    const behind = { colours: [colors["base-100"], colors.neutral] };
    const text = colors["base-content"];
    expect(contrastOn(behind, text)).toBe(
      Math.min(...behind.colours.map((each) => contrastRatio(text, each))),
    );
    const page = { colours: [colors["base-100"]] };
    expect(contrastOn(page, text, 0.5)).toBe(contrastRatio(text, colors["base-100"], 0.5));
  });

  it("is suggested Text where it reads on them all, else the theme colour that reads best", () => {
    const suggested = (on: string, to: string, needed = AA_TEXT) => {
      const behind = seenBehind(studio, { on, to }, "colors");
      if (behind === undefined) throw new Error("no colours");
      return { ref: readableTextColour(studio, behind, needed), behind };
    };
    expect(suggested("base-100", "base-200").ref).toBe("base-content");
    // Dark ends: Text doesn't read on them, a light shade of a theme colour does.
    const dark = suggested("primary-900", "neutral");
    expect(dark.ref).toBeDefined();
    expect(dark.ref).not.toBe("base-content");
    expect(contrastOn(dark.behind, colors["base-content"])).toBeLessThan(AA_TEXT);
    // Nothing reads on both black and white, or at an impossible ratio.
    expect(suggested("[#ffffff]", "[#000000]").ref).toBeUndefined();
    expect(suggested("primary-900", "neutral", 22).ref).toBeUndefined();
  });

  it("is mixed as a screen draws it", () => {
    expect(contrastOn({ colours: [hexToOklch("#808080")] }, hexToOklch("#ffffff"))).toBeCloseTo(
      3.95,
      1,
    );
  });
});
