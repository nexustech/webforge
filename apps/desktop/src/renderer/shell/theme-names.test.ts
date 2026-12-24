import { FONT_PAIRINGS, THEME_PRESETS } from "@webforge/themes";
import { describe, expect, it } from "vitest";
import { pairingAbout, pairingName, presetAbout, presetName } from "./theme-names.js";

/** The most characters a description has: two lines in New Site's list, and small for an AI. */
const ABOUT_MAX = 70;

describe("the words of the built-in themes and the font pairings (#2109)", () => {
  const listed = [
    ...THEME_PRESETS.map(({ preset }) => ({
      id: preset,
      name: presetName(preset),
      about: presetAbout(preset),
    })),
    ...FONT_PAIRINGS.map(({ id }) => ({ id, name: pairingName(id), about: pairingAbout(id) })),
  ];

  it("names and describes every one, so a new one needs its words", () => {
    expect(listed.filter(({ id, name }) => name === id).map(({ id }) => id)).toEqual([]);
    expect(listed.filter(({ about }) => about === undefined).map(({ id }) => id)).toEqual([]);
  });

  it("says each in a short phrase of its own", () => {
    const abouts = listed.map(({ about }) => about ?? "");
    expect(abouts.filter((about) => about.length > ABOUT_MAX)).toEqual([]);
    expect(abouts.filter((about) => about.endsWith("."))).toEqual([]);
    expect(new Set(abouts).size).toBe(abouts.length);
  });

  it("gives one it doesn't know its id, and no description", () => {
    expect(presetName("from-a-newer-version")).toBe("from-a-newer-version");
    expect(presetAbout("from-a-newer-version")).toBeUndefined();
    expect(pairingName("to-come")).toBe("to-come");
    expect(pairingAbout("to-come")).toBeUndefined();
  });
});
