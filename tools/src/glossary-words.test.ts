import { readFileSync } from "node:fs";
import { AVOIDED_WORDS, EVERYDAY_WORDS } from "@webforge/i18n/avoided-words";
import { describe, expect, it } from "vitest";

/** The glossary (`research/product/01-terminology.md`), in lower case. */
const GLOSSARY = readFileSync(
  new URL("../../research/product/01-terminology.md", import.meta.url),
  "utf8",
).toLowerCase();

/** Whether `text` has `word` (or phrase) whole: not inside a longer word. */
function usesWhole(text: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "u").test(text);
}

describe("the words a search tries for another (#1938)", () => {
  it("are words the glossary uses, as whole words, so a word it drops fails here", () => {
    const missing = [...AVOIDED_WORDS, ...EVERYDAY_WORDS]
      .flatMap(({ finds }) => finds)
      .filter((word) => !usesWhole(GLOSSARY, word));
    expect(missing).toEqual([]);
  });

  it("finds a word only whole, never inside another", () => {
    expect(usesWhole("a suitable note", "note")).toBe(true);
    expect(usesWhole("suitable, denote", "table")).toBe(false);
    expect(usesWhole("denote", "note")).toBe(false);
    expect(usesWhole("**ai apps**", "ai apps")).toBe(true);
  });
});
