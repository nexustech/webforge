import { describe, expect, it } from "vitest";
import { EVERYDAY_WORDS, searchVariants } from "./avoided-words.js";

describe("EVERYDAY_WORDS (#1938)", () => {
  // That each finds a word the glossary uses is `tools/src/glossary-words.test.ts`'s, which can
  // read the glossary.
  it("finds words in lower case, and never the word it matches", () => {
    for (const { match, finds } of EVERYDAY_WORDS) {
      expect(finds.length).toBeGreaterThan(0);
      for (const word of finds) {
        expect(word).toBe(word.toLowerCase());
        expect(match.test(word), `${match} matches ${word}`).toBe(false);
      }
    }
  });
});

describe("searchVariants (#1938)", () => {
  it("gives the query as typed first, then the app's word for an everyday one", () => {
    expect(searchVariants("deploy site")).toEqual(["deploy site", "publish site"]);
    expect(searchVariants("Padding")).toEqual(["Padding", "space inside"]);
    expect(searchVariants("color")).toEqual(["color", "colour"]);
  });

  it("puts the glossary's word for an avoided one too, as #1933's search did", () => {
    expect(searchVariants("picture frames")).toEqual(["picture frames", "image frames"]);
  });

  it("tries a phrase before the words in it", () => {
    expect(searchVariants("website address")).toEqual([
      "website address",
      "web address",
      "site address",
    ]);
  });

  it("tries each of several words, and each pair, each once", () => {
    const variants = searchVariants("upload photo");
    expect(variants[0]).toBe("upload photo");
    expect(variants).toContain("upload image");
    expect(variants).toContain("publish image");
    expect(variants).toContain("image image");
    expect(new Set(variants).size).toBe(variants.length);
  });

  it("gives a query with no such word alone", () => {
    expect(searchVariants("gallery")).toEqual(["gallery"]);
    expect(searchVariants("")).toEqual([""]);
  });

  it("stops at 32 variants, however many everyday words a query has", () => {
    const long = "deploy padding margin color upload snapshot comment typeface spreadsheet assets";
    const variants = searchVariants(long);
    expect(variants).toHaveLength(32);
    expect(variants[0]).toBe(long);
  });
});
