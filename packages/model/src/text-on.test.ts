import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  edgeName,
  type Ground,
  labelledText,
  labelOnName,
  MAIN_FILL,
  parseEdge,
  parseTextOn,
  textOnName,
  textOnNamesIn,
  textOnVariable,
} from "./text-on.js";

const SECTION: Ground = { on: "base-100", surface: "section" };

describe("the name of the text's colour on a Background with none in the theme (#2974)", () => {
  it.each<[Ground, string]>([
    [{ on: "primary-300" }, "on-primary-300"],
    [{ on: "own-sky" }, "on-own-sky"],
    [{ on: "own-sky-700" }, "on-own-sky-700"],
    [{ on: "[#1f6feb]" }, "on-1f6feb"],
    [{ on: "primary", to: "accent" }, "on-primary--accent"],
    [{ on: "base-200", to: "[#1f6feb]" }, "on-base-200--1f6feb"],
    // See-through (#3017): all that shows through it is in the name too, and the text it has.
    [
      { on: "accent-800/80", from: "base-content", behind: { on: "base-100" } },
      "on-accent-800-o80--from--base-content--over--base-100",
    ],
    [
      { on: "[#1f6feb]/20", from: "base-content", behind: "otherPalette" },
      "on-1f6feb-o20--from--base-content--over--other",
    ],
    [
      {
        on: "own-sky/20",
        to: "accent",
        behind: { on: "primary/80", from: "primary-content", behind: SECTION },
      },
      "on-own-sky-o20--accent--over--primary-o80--from--primary-content--over--section",
    ],
    [{ on: "primary", from: "neutral-content" }, "on-primary--from--neutral-content"],
  ])("of %j is %s, and is read back", (ground, name) => {
    expect(textOnName(ground)).toBe(name);
    expect(parseTextOn(name)).toEqual(ground);
  });

  it("is one name in a section, striped or not, as what draws one doesn't know which it is", () => {
    const on = (surface: "section" | "stripe") =>
      textOnName({ on: "primary/20", behind: { on: "base-100", surface } });
    expect(on("stripe")).toBe(on("section"));
  });

  it("is none where what's seen can't be known, and leaves out what a solid colour covers", () => {
    expect(textOnName({ on: "primary/20", behind: "picture" })).toBeUndefined();
    expect(
      textOnName({ on: "primary/20", behind: { on: "base-100/60", behind: "picture" } }),
    ).toBeUndefined();
    expect(textOnName({ on: "primary/20" })).toBeUndefined();
    expect(textOnName({ on: "--wf-turn" })).toBeUndefined();
    expect(textOnName({ on: "primary", to: "gone" })).toBeUndefined();
    expect(textOnName({ on: "primary/20", behind: { on: "base-100", surface: "card" } })).toBe(
      undefined,
    );
    expect(textOnName({ on: "primary-300", behind: SECTION })).toBe("on-primary-300");
  });

  it("is read back as the ground it was given for, whatever that is, or is none", () => {
    const solid = fc.constantFrom(
      "primary",
      "primary-300",
      "[#1f6feb]",
      "own-a1",
      "base-100",
      "red",
    );
    const colour = fc
      .tuple(solid, fc.constantFrom("", "/20", "/90"))
      .map(([base, opacity]) => `${base}${opacity}`);
    const from = fc.constantFrom<string>(
      "base-content",
      "primary-600",
      "[#ffffff]",
      "accent/50",
      "own-a1",
      "",
    );
    const layer = fc.record({ on: colour, to: colour, from }, { requiredKeys: ["on"] });
    const end = fc.constantFrom<NonNullable<Ground["behind"]>>(SECTION, "otherPalette", "picture", {
      on: "neutral",
    });
    fc.assert(
      fc.property(fc.array(layer, { minLength: 1, maxLength: 14 }), end, (layers, under) => {
        const ground = layers.reduceRight<NonNullable<Ground["behind"]>>(
          (behind, each) => ({ ...each, behind }),
          under,
        );
        if (typeof ground === "string") return;
        const name = textOnName(ground);
        if (name === undefined) return;
        const read = parseTextOn(name);
        expect(read).toBeDefined();
        expect(read && textOnName(read)).toBe(name);
      }),
      { numRuns: 2000 },
    );
    // One more layer than is read back.
    const nested = (layers: number): Ground =>
      layers === 1 ? { on: "primary" } : { on: "primary/20", behind: nested(layers - 1) };
    expect(parseTextOn(textOnName(nested(12)) ?? "")).toBeDefined();
    expect(textOnName(nested(13))).toBeUndefined();
    // What the text has is a role alone; a chosen colour isn't one (#3017).
    for (const chosen of ["primary-600", "[#ffffff]", "accent/50"]) {
      expect(textOnName({ on: "primary/20", from: chosen, behind: SECTION })).toBeUndefined();
    }
  });

  it.each([
    "primary-300",
    "on-",
    "on-nothing",
    "on-primary-300/80",
    "on-primary-301",
    "on-[#1f6feb]",
    "on-1F6FEB",
    "on-primary--",
    "on-primary--accent--neutral",
    "on-primary-300;color:red",
    "on-section",
    "on-other",
    "on-primary-o20",
    "on-primary-o25--over--section",
    "on-primary--over--section",
    "on-primary-o20--over",
    "on-primary-o20--from--over--section",
    "on-primary-o20--from--red--over--section",
    "on-primary-o20--from--primary-300--over--section",
    "on-primary-o20--from--base-content--primary--over--section",
    `on-${"primary-o20--over--".repeat(12)}section`,
  ])("isn't %s", (name) => {
    expect(parseTextOn(name)).toBeUndefined();
  });

  it("names a filled button's edge by its fill and what it's on, and reads it back (#3015)", () => {
    const over = { on: "primary/80", from: "primary-content", behind: SECTION };
    const names = {
      "edge-main--at--primary": edgeName(MAIN_FILL, { on: "primary" }),
      "edge-secondary--at--primary-300--accent": edgeName(
        { on: "secondary" },
        { on: "primary-300", to: "accent" },
      ),
      // The text on either has no part in it.
      "edge-main--at--primary-o80--over--section": edgeName(MAIN_FILL, over),
      "edge-1f6feb-o50--over--primary--at--primary": edgeName(
        { on: "[#1f6feb]/50", behind: { on: "primary", from: "primary-content" } },
        { on: "primary" },
      ),
    };
    for (const [name, made] of Object.entries(names)) {
      expect(made).toBe(name);
      const read = parseEdge(name);
      expect(read && edgeName(read.fill, read.ground)).toBe(name);
      expect(textOnNamesIn([`[--wf-edge:var(${textOnVariable(name)})]`])).toEqual([name]);
    }
    expect(edgeName(MAIN_FILL, { on: "neutral/60", behind: "picture" })).toBeUndefined();
    expect(edgeName(MAIN_FILL, SECTION)).toBeUndefined();
    for (const other of [
      "edge-primary",
      "edge---at--primary",
      "edge-main--at",
      "edge-main--at--main",
      "edge-main--primary--at--primary",
      "edge-main--at--primary--at--primary",
      "edge-main--at--primary--from--primary-content",
      "edge-red--at--primary",
      "on-main",
    ]) {
      expect(parseEdge(other), other).toBeUndefined();
      expect(textOnNamesIn([`--wf-${other}`]), other).toEqual([]);
    }
  });

  it("is found in classes and in CSS, once each, whatever else is typed there", () => {
    const seeThrough = "on-primary-o20--from--base-content--over--section";
    expect(
      textOnNamesIn([
        "max-md:hover:text-(--wf-on-primary-300)! p-4",
        "text-(--wf-on-1f6feb)!",
        `a { color: var(${textOnVariable("on-primary-300")}); b: var(--wf-on-made-up) }`,
        "--wf-on-primary--accent",
        "--wf-on-primary--accent--neutral",
        "on-secondary-300",
        `[--wf-paper:var(${textOnVariable(labelOnName(seeThrough))})]`,
      ]),
    ).toEqual([`label-${seeThrough}`, "on-1f6feb", "on-primary--accent", "on-primary-300"]);
    expect(labelledText(`label-${seeThrough}`)).toBe(seeThrough);
    expect(labelledText(seeThrough)).toBeUndefined();
  });
});
