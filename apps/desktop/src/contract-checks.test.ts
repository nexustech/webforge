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

/**
 * `source` without its comments, so a commented-out line counts for nothing: block comments, and
 * `//` to the end of its line where it doesn't follow a `:` or a quote (an address's `https://`).
 */
const withoutComments = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(?<![:"'`])\/\/.*$/gm, "");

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
