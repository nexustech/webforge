import { join } from "node:path";
import { isTestOrStory, sourcesMatching } from "@webforge/test-utils/sources";
import { describe, expect, it } from "vitest";

// The editor writes a file's size one way, `formatFileSize` in @webforge/i18n (#1732; UI rules
// §8.1): this fails a second formatter in the renderer, the editor's shared code, its worker and
// preload, or a package. That the places using it agree is `renderer/file-sizes.test.ts`'s.

/** The repository, whose sources it reads. */
const ROOT = join(import.meta.dirname, "../../..");

/** `Intl`'s byte units: a size, whatever the line says. */
const BYTE_UNIT = String.raw`"(giga|mega|kilo)byte"`;

/**
 * A division by what turns bytes into KB, MB or GB, counted either way: 1,024, 1,048,576, 1e6 or
 * 1e9. Taken as a size only with a size word on the same line ({@link SIZE_WORD}), so a frame's
 * 1,024 px or megapixels (#1775) aren't. A division by 1,000 is as often seconds, so it's left out.
 */
const SIZE_DIVISION = String.raw`/ \(?(1024|1_?048_?576|1_000_000|1e6|1_000_000_000|1e9)([^0-9_]|$)`;

/** What a line that writes a size has beside its sum. */
const SIZE_WORD = /\b((kilo|mega|giga)?bytes?|[KMG]B|size)\b/i;

/** Lines `git grep` should look at: either kind, for the per-line check below. */
const CANDIDATE = `${BYTE_UNIT}|${SIZE_DIVISION}`;

/** Whether `line` formats a file's size itself. */
function ownSizeFormat(line: string): boolean {
  if (new RegExp(BYTE_UNIT).test(line)) return true;
  return new RegExp(SIZE_DIVISION).test(line) && SIZE_WORD.test(line);
}

/** The one place that formats sizes. */
const THE_FORMATTER = "packages/i18n/src/file-size.ts";

describe("one file-size format (#1732, #1775)", () => {
  it("finds a size formatted by hand", () => {
    expect(ownSizeFormat('    unit: "megabyte",')).toBe(true);
    expect(ownSizeFormat('    unit: megabytes ? "megabyte" : "kilobyte",')).toBe(true);
    expect(ownSizeFormat('    unit: "gigabyte",')).toBe(true);
    expect(ownSizeFormat("const kb = Math.round(bytes / 1024);")).toBe(true);
    expect(ownSizeFormat("const mb = size / (1024 * 1024);")).toBe(true);
    expect(ownSizeFormat("const mb = bytes / 1_048_576;")).toBe(true);
    expect(ownSizeFormat("}).format(bytes / 1_000_000);")).toBe(true);
    expect(ownSizeFormat("const gb = bytes / 1e9;")).toBe(true);
    // Made to fail (#1775): 50 megabytes worked out by hand, beside its bare number.
    // biome-ignore lint/suspicious/noTemplateCurlyInString: it's source text under test.
    expect(ownSizeFormat("const label = `${50_000_000 / 1e6} megabytes`;")).toBe(true);
  });

  it("leaves pixel maths, seconds and the limits' own constants alone (#1775)", () => {
    expect(ownSizeFormat("const seconds = Math.ceil(ms / 1000);")).toBe(false);
    expect(ownSizeFormat("const MAX = 50 * 1024 * 1024;")).toBe(false);
    expect(ownSizeFormat("export const MAX_MEDIA_BYTES = 50_000_000;")).toBe(false);
    expect(ownSizeFormat("const scale = frame.width / 1024;")).toBe(false);
    expect(ownSizeFormat("const megapixels = (width * height) / 1_000_000;")).toBe(false);
  });

  it("has no other code in the editor format a file's size", () => {
    const others = sourcesMatching(ROOT, CANDIDATE, [
      "apps/desktop/src/renderer",
      "apps/desktop/src/shared",
      "apps/desktop/src/worker",
      "apps/desktop/src/preload",
      "packages/*/src",
    ])
      .filter((file) => !isTestOrStory(file.path) && file.path !== THE_FORMATTER)
      .flatMap((file) =>
        file.text
          .split("\n")
          .map((line, index) => ({ line, at: `${file.path}:${index + 1}` }))
          .filter(({ line }) => ownSizeFormat(line))
          .map(({ at }) => at),
      );
    expect(others).toEqual([]);
  });
});
