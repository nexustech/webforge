import { describe, expect, it } from "vitest";
import {
  type Ground,
  labelledText,
  labelOnName,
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
