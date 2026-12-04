import { readFileSync } from "node:fs";
import { AVOIDED_WORDS, EVERYDAY_WORDS } from "@webforge/i18n/avoided-words";
import { describe, expect, it } from "vitest";

/** The glossary (`research/product/01-terminology.md`), in lower case. */
const GLOSSARY = readFileSync(
  new URL("../../research/product/01-terminology.md", import.meta.url),
  "utf8",
).toLowerCase();

describe("the words a search tries for another (#1938)", () => {
  it("are words the glossary uses, so a word it drops fails here", () => {
    const missing = [...AVOIDED_WORDS, ...EVERYDAY_WORDS]
      .flatMap(({ finds }) => finds)
      .filter((word) => !GLOSSARY.includes(word));
    expect(missing).toEqual([]);
  });
});
