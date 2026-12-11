import { join } from "node:path";
import { sourcesMatching } from "@webforge/test-utils/sources";
import { describe, expect, it } from "vitest";
import { internalChannels, ipcDomains, windowChannels } from "./shared/ipc-contract.js";

// Every record of IPC calls gets the contract kit's checks (#1987, anti-pattern 32): a call moved
// into a record of its own (the Help window's, media's internal call) lost them twice, silently,
// as its domain's contract test still ran for the record it named.

/** The repository, whose sources it reads. */
const ROOT = join(import.meta.dirname, "../../..");

/** The records a map in ipc-contract.ts lists (`media: mediaInternalChannels`), from its source. */
const recordsIn = (source: string, map: string): string[] => {
  const block = new RegExp(`export const ${map} = \\{([^}]*)\\}`).exec(source)?.[1] ?? "";
  return [...block.matchAll(/:\s*(\w+Channels)\b/g)].flatMap((match) => match[1] ?? []);
};

/** What a `/` follows when it opens a regular expression rather than dividing. */
const BEFORE_REGEX = new Set(["", "(", ",", "=", ":", "[", "!", "&", "|", "?", "{", "}", ";"]);

/** Where the literal opened by the quote at `start` ends: just past its closing quote. */
function quotedEnd(source: string, start: number): number {
  const quote = source[start];
  let at = start + 1;
  while (at < source.length && source[at] !== quote) at += source[at] === "\\" ? 2 : 1;
  return at + 1;
}

/** Where the regular expression opened at `start` ends: past its closing `/` and its flags. */
function regexEnd(source: string, start: number): number {
  let at = start + 1;
  let inClass = false;
  while (at < source.length && (inClass || source[at] !== "/") && source[at] !== "\n") {
    if (source[at] === "\\") at += 1;
    else if (source[at] === "[") inClass = true;
    else if (source[at] === "]") inClass = false;
    at += 1;
  }
  at += 1;
  while (/\w/.test(source[at] ?? "")) at += 1;
  return at;
}

/**
 * `source` without its comments, so a commented-out line counts for nothing. It reads the source
 * as a scanner would: a `//` or `/*` inside a string, a template or a regular expression (an
 * address's `file:///`) isn't a comment, and a `/*` inside a line comment opens nothing.
 */
function withoutComments(source: string): string {
  let kept = "";
  let at = 0;
  while (at < source.length) {
    const two = source.slice(at, at + 2);
    if (two === "//") {
      const end = source.indexOf("\n", at);
      at = end === -1 ? source.length : end;
    } else if (two === "/*") {
      const end = source.indexOf("*/", at + 2);
      at = end === -1 ? source.length : end + 2;
    } else {
      const char = source[at] ?? "";
      const isQuote = char === '"' || char === "'" || char === "`";
      const isRegex = char === "/" && BEFORE_REGEX.has(kept.trimEnd().at(-1) ?? "");
      const end = isQuote ? quotedEnd(source, at) : isRegex ? regexEnd(source, at) : at + 1;
      kept += source.slice(at, end);
      at = end;
    }
  }
  return kept;
}

/** The records a contract test's source runs `describeChannels` for. */
const coveredIn = (source: string): string[] =>
  [...withoutComments(source).matchAll(/describeChannels\(\s*"[^"]+",\s*(\w+)/g)].flatMap(
    (match) => match[1] ?? [],
  );

describe("every call's contract checks (#1987)", () => {
  it("counts only a describeChannels that runs, not one in a comment", () => {
    const source = [
      'describeChannels("media", mediaChannels);',
      '// describeChannels("media internal", mediaInternalChannels);',
      '/* describeChannels("help window", helpWindowChannels); */',
      "/*",
      ' describeChannels("old", oldChannels);',
      " */",
      'const link = "https://example.com/"; describeChannels("site", siteChannels);',
    ].join("\n");

    expect(coveredIn(source)).toEqual(["mediaChannels", "siteChannels"]);
  });

  it("reads past a // or /* in a string, a template, a regular expression or a line comment", () => {
    const source = [
      'const file = "file:///C:/shop.jpg"; describeChannels("clipboard", clipboardChannels);',
      "// reads ipc/*.test.ts",
      'describeChannels("fonts", fontsChannels);',
      'const slashes = /\\/\\//; describeChannels("posts", postsChannels);',
      'const path = `a/*b`; describeChannels("prefs", prefsChannels); // b*/',
      'const half = 1 / 2; describeChannels("themes", themesChannels);',
    ].join("\n");

    expect(coveredIn(source)).toEqual([
      "clipboardChannels",
      "fontsChannels",
      "postsChannels",
      "prefsChannels",
      "themesChannels",
    ]);
  });

  it("runs describeChannels for every record the contract lists, so a moved call keeps its checks", () => {
    const [contract] = sourcesMatching(ROOT, "export const ipcDomains", [
      "apps/desktop/src/shared/ipc-contract.ts",
    ]);
    const listed = ["ipcDomains", "windowChannels", "internalChannels"].flatMap((map) =>
      recordsIn(withoutComments(contract?.text ?? ""), map),
    );
    // The domains' contract tests, where each block names its record.
    const covered = new Set(
      sourcesMatching(ROOT, "describeChannels(", ["apps/desktop/src/shared/ipc/*.test.ts"], {
        fixed: true,
      }).flatMap(({ text }) => coveredIn(text)),
    );

    // Every domain, window and internal record: a misread source would find fewer.
    expect(listed.length).toBe(
      Object.keys(ipcDomains).length +
        Object.keys(windowChannels).length +
        Object.keys(internalChannels).length,
    );
    expect(listed.filter((record) => !covered.has(record))).toEqual([]);
  });
});
