import { describe, expect, it } from "vitest";
import { parseColorRef } from "./color-ref.js";
import { parseTextOn, textOnName, textOnNamesIn, textOnVariable } from "./text-on.js";

const nameOf = (...refs: string[]) => textOnName(refs.flatMap((ref) => parseColorRef(ref) ?? []));

describe("the name of the text's colour on a Background with none in the theme (#2974)", () => {
  it.each([
    [["primary-300"], "on-primary-300"],
    [["own-sky"], "on-own-sky"],
    [["own-sky-700"], "on-own-sky-700"],
    [["[#1F6FEB]"], "on-1f6feb"],
    [["primary", "accent"], "on-primary--accent"],
    [["base-200", "[#1f6feb]"], "on-base-200--1f6feb"],
    [["primary-300/80"], "on-primary-300-at-80"],
    [["own-sky/90", "[#1f6feb]/70"], "on-own-sky-at-90--1f6feb-at-70"],
  ])("of %j is %s, and is read back", (refs, name) => {
    expect(nameOf(...refs)).toBe(name);
    expect(parseTextOn(name)).toEqual(refs.map((ref) => ref.toLowerCase()));
  });

  it.each([
    "primary-300",
    "on-",
    "on-nothing",
    "on-primary-300/80",
    "on-primary-301",
    "on-primary-300-at-81",
    "on-primary-300-at-80-at-80",
    "on-primary-at-",
    "on-[#1f6feb]",
    "on-1F6FEB",
    "on-primary--",
    "on-primary--accent--neutral",
    "on-primary-300;color:red",
  ])("isn't %s", (name) => {
    expect(parseTextOn(name)).toBeUndefined();
  });

  it("is found in classes and in CSS, once each, whatever else is typed there", () => {
    expect(
      textOnNamesIn([
        "max-md:hover:text-(--wf-on-primary-300)! p-4",
        "text-(--wf-on-1f6feb)!",
        `a { color: var(${textOnVariable("on-primary-300")}); b: var(--wf-on-made-up) }`,
        "--wf-on-primary--accent",
        "--wf-on-primary--accent--neutral",
        "on-secondary-300",
      ]),
    ).toEqual(["on-1f6feb", "on-primary--accent", "on-primary-300"]);
  });
});
