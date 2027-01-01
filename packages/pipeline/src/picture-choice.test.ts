import { describe, expect, it } from "vitest";
import { chosenFrom, matchesMedia } from "./picture-choice.js";

const PHONE = { width: 412, height: 823, density: 1.75 };
const WIDTHS = "a-640.webp 640w, a-1280.webp 1280w, a-1920.webp 1920w";

describe("chosenFrom (#2286): the file a phone picks", () => {
  it.each([
    // 412 × 1.75 = 721 px: 640 isn't enough.
    ["the whole window", "100vw", "a-1280.webp"],
    ["half of it", "50vw", "a-640.webp"],
    ["wide screens' size left out", "(min-width: 1024px) 50vw, 100vw", "a-1280.webp"],
    ["a screen it does match", "(min-width: 400px) 50vw, 100vw", "a-640.webp"],
    [
      "a wide screen's bounds together",
      "(min-width: 400px) and (max-width: 500px) 10vw, 200vw",
      "a-640.webp",
    ],
    ["rem", "20rem", "a-640.webp"],
    ["the least of two", "(min-width: 1024px) min(384px, 34vw), min(576px, 100vw)", "a-1280.webp"],
    ["the most of two, by its height", "max(50vw, 94vh)", "a-1920.webp"],
    ["a sum", "calc(100vw - 2 * (3rem + 10px))", "a-640.webp"],
    ["a clamp", "clamp(100px, 200vw, 300px)", "a-640.webp"],
    ["brackets in brackets", "min(calc(50vw + 1px), (200px)), 100vw", "a-640.webp"],
    ["none said", undefined, "a-1280.webp"],
    ["nonsense", "wide", "a-1280.webp"],
    ["a unit it can't have", "50%", "a-1280.webp"],
    ["something left open", "min(100px, 200px", "a-1280.webp"],
  ])("for %s", (_what, sizes, file) => {
    expect(chosenFrom(WIDTHS, sizes, PHONE)).toBe(file);
  });

  it("is the widest when none has enough pixels", () => {
    expect(chosenFrom("a-100.webp 100w, a-200.webp 200w", "100vw", PHONE)).toBe("a-200.webp");
  });

  it("reads densities, and a file with none as 1x", () => {
    expect(chosenFrom("a.png, a2.png 2x, a3.png 3x", undefined, PHONE)).toBe("a2.png");
  });

  it("is nothing when nothing is offered", () => {
    expect(chosenFrom(" , ", "100vw", PHONE)).toBeUndefined();
  });
});

describe("matchesMedia (#2286)", () => {
  it.each([
    ["(min-width: 30rem)", false],
    ["(max-width: 30rem)", true],
    ["(min-width: 20rem) and (max-width: 25rem)", false],
    ["print", true],
    ["(min-width: wide)", true],
    ["", true],
  ])("%s is %s on a phone", (query, matches) => {
    expect(matchesMedia(query, PHONE)).toBe(matches);
  });
});
