import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkCatalogueWords,
  failsWords,
  findAvoidedWords,
  formatAvoidedWords,
} from "./avoided-words.js";

describe("the glossary's avoided words in the catalogue (#1736)", () => {
  const CATALOGUE = join(import.meta.dirname, "../../../packages/i18n/src/en");

  it("fails a button that names the app's Image with another word, so the check can fail", () => {
    const source = [
      "export const media = {",
      '  "media.upload": "Upload a photo",',
      '  "media.attach": "Attach a document",',
      '  "media.login": "Log in to see it",',
      '  "media.progress": "Building page 2 of 5",',
      '  "media.kinds": "Components",',
      "} as const;",
    ].join("\n");

    const found = findAvoidedWords(source, "en/media.ts");
    expect(found.map(({ where, use }) => [where, use])).toEqual([
      ["media.upload", "Image"],
      ["media.attach", "File"],
      ["media.login", "sign in"],
      ["media.progress", "get ready"],
      ["media.kinds", "Section, Element"],
    ]);
    expect(found.every((each) => each.escaped === undefined)).toBe(true);
  });

  it("lets a blog post's picture and a real photograph in a sentence through, with their reason", () => {
    const source = [
      "export const blog = {",
      "  // A post's own picture (6.10).",
      "  // words: a blog post's picture, as the glossary has it",
      '  "blog.field.picture": "Picture",',
      "  // words: a real photograph the person will supply, not the app's Image",
      '  "notes.placeholder": "Swap this photo before launch",',
      "} as const;",
    ].join("\n");

    expect(
      findAvoidedWords(source, "en/blog.ts").map(({ where, escaped }) => [where, escaped]),
    ).toEqual([
      ["blog.field.picture", "a blog post's picture, as the glossary has it"],
      ["notes.placeholder", "a real photograph the person will supply, not the app's Image"],
    ]);
  });

  it("takes a reason only from the comments just above, and passes the glossary's own words", () => {
    const source = [
      "export const theme = {",
      "  // words: an Image's own picture",
      '  "theme.a": "Images",',
      '  "theme.b": "A photo of the shop",',
      '  "theme.c": "Built-in themes",',
      '  "theme.d": "Images and files",',
      "} as const;",
    ].join("\n");

    // theme.a uses no avoided word, so its escape is unneeded; theme.b's line has no comment of
    // its own above it.
    expect(
      findAvoidedWords(source, "en/theme.ts").map(({ where, use, escaped }) => [
        where,
        use,
        escaped,
      ]),
    ).toEqual([
      ["theme.a", "", "an Image's own picture"],
      ["theme.b", "Image", undefined],
    ]);
  });

  it("finds none left without a reason in the app's catalogue", () => {
    expect(checkCatalogueWords(CATALOGUE, CATALOGUE).filter(failsWords)).toEqual([]);
  });

  it("reports every avoided word in a message, once", () => {
    const source = 'export const m = {\n  "media.drop": "Drop pictures or documents here.",\n};\n';
    expect(findAvoidedWords(source, "en/media.ts").map(({ where, use }) => [where, use])).toEqual([
      ["media.drop", "Image; File"],
    ]);
  });

  it("fails an escape over a message with no avoided word left, once for its texts", () => {
    const source = [
      "export const m = {",
      "  // words: a blog post's picture, as the glossary has it",
      '  "blog.count": one ? "1 image" : "{count} images",',
      "  // words: a blog post's picture, as the glossary has it",
      '  "blog.picture": one ? "1 picture" : "{count} images",',
      "};",
    ].join("\n");
    const found = findAvoidedWords(source, "en/blog.ts");
    expect(found.filter(failsWords).map(({ where, use }) => [where, use])).toEqual([
      ["blog.count", ""],
    ]);
    expect(formatAvoidedWords(found.filter(failsWords))).toContain(
      '"1 image" (no avoided word: remove its // words: comment)',
    );
  });

  it("formats one line per message, with the glossary's word", () => {
    const message = formatAvoidedWords([
      { file: "en/media.ts", line: 2, where: "media.upload", text: "Upload a photo", use: "Image" },
    ]);
    expect(message).toContain('en/media.ts:2  media.upload: "Upload a photo" (say Image)');
    expect(message).toContain("// words: <reason>");
  });
});
