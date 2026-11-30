import { join } from "node:path";
import { isTestOrStory, sourcesMatching } from "@webforge/test-utils/sources";
import { describe, expect, it } from "vitest";

// The editor writes a file's size one way, `formatFileSize` in @webforge/i18n (#1732; UI rules
// §8.1): this fails a second formatter in the renderer or a package. That the places using it agree
// is `renderer/file-sizes.test.ts`'s.

/** The repository, whose sources it reads. */
const ROOT = join(import.meta.dirname, "../../..");

/**
 * A line that formats a size itself: `Intl`'s "megabyte" or "kilobyte" unit, or a division by 1,024,
 * 1,048,576 or 1,000,000. Narrow on purpose, so it finds a second size formatter and nothing else
 * (a division by 1,000 is as often seconds). An extended regular expression, for `git grep` and
 * JavaScript alike.
 */
const OWN_SIZE_FORMAT = String.raw`"(mega|kilo)byte"|/ \(?(1024|1_?048_?576|1_000_000)([^0-9_]|$)`;

/** The one place that formats sizes. */
const THE_FORMATTER = "packages/i18n/src/file-size.ts";

describe("one file-size format (#1732)", () => {
  it("finds a size formatted by hand", () => {
    const own = new RegExp(OWN_SIZE_FORMAT);
    expect(own.test('    unit: "megabyte",')).toBe(true);
    expect(own.test('    unit: megabytes ? "megabyte" : "kilobyte",')).toBe(true);
    expect(own.test("Math.round(bytes / 1024)")).toBe(true);
    expect(own.test("bytes / (1024 * 1024)")).toBe(true);
    expect(own.test("bytes / 1_048_576")).toBe(true);
    expect(own.test("}).format(bytes / 1_000_000);")).toBe(true);
    expect(own.test("const seconds = Math.ceil(ms / 1000);")).toBe(false);
    expect(own.test("const MAX = 50 * 1024 * 1024;")).toBe(false);
  });

  it("has no other code in the editor format a file's size", () => {
    const others = sourcesMatching(ROOT, OWN_SIZE_FORMAT, [
      "apps/desktop/src/renderer",
      "packages/*/src",
    ])
      .filter((file) => !isTestOrStory(file.path) && file.path !== THE_FORMATTER)
      .map((file) => file.path);
    expect(others).toEqual([]);
  });
});
