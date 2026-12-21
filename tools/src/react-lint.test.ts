import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { lintDiagnostics } from "./lib/biome-plugin.js";

// Biome's React rules run (#2649). Biome turns its `react` domain on only for a package whose
// dependencies list `react@>=16`, and every package here lists `"react": "catalog:"`, which it
// doesn't read as a version: so `biome.json` sets the domain by hand. These lint a planted file in
// the site components and one in the renderer, in a scratch checkout with the repository's own
// `biome.json`: one for each test, which tempDirFactory removes after it, pass or fail.

const repo = fileURLToPath(new URL("../..", import.meta.url));

/** `biome.json`, as far as this reads it: the rest is kept as it is. */
const configSchema = z.looseObject({
  linter: z.looseObject({ domains: z.record(z.string(), z.string()).optional() }),
  overrides: z.array(z.looseObject({ plugins: z.array(z.string()).optional() })).optional(),
});

const PLANTED = `export function Planted({
  html,
  items,
}: {
  readonly html: string;
  readonly items: readonly string[];
}) {
  return (
    <>
      <div dangerouslySetInnerHTML={{ __html: html }} />
      <ul>
        {items.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </>
  );
}
`;

const FILES = [
  "packages/site-components/src/planted.tsx",
  "apps/desktop/src/renderer/planted.tsx",
] as const;

const RULES = ["lint/security/noDangerouslySetInnerHtml", "lint/suspicious/noArrayIndexKey"];

/**
 * Makes `root` a checkout with the repository's `biome.json` (less its overrides' plugins, whose
 * files aren't there, and with `domains` as `keepDomains` says), React listed as every package
 * lists it, and {@link PLANTED} at each of {@link FILES}. What Biome reports there, by file, as
 * `<category>: <severity>`: only an error fails `biome ci`.
 */
function reportsIn(root: string, keepDomains: boolean): Map<string, string[]> {
  const config = configSchema.parse(JSON.parse(readFileSync(join(repo, "biome.json"), "utf8")));
  const { $schema: _schema, vcs: _vcs, ...rest } = config;
  const { domains: _domains, ...linter } = config.linter;
  const scratch = {
    ...rest,
    linter: keepDomains ? config.linter : linter,
    overrides: config.overrides?.map(({ plugins: _plugins, ...override }) => override),
  };
  writeFileSync(join(root, "biome.json"), JSON.stringify(scratch));
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ dependencies: { react: "catalog:" } }),
  );
  for (const file of FILES) {
    mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, file), PLANTED);
  }
  const byFile = new Map<string, string[]>(FILES.map((file) => [file, []]));
  for (const { category, severity, path } of lintDiagnostics(FILES, root, root)) {
    byFile.get(path)?.push(`${category}: ${severity}`);
  }
  return byFile;
}

describe("Biome's React rules (#2649)", () => {
  const scratchDir = tempDirFactory("react-lint-");

  it("fail `biome ci` on set HTML and an index key in the site components and the renderer", () => {
    for (const [file, reports] of reportsIn(scratchDir(), true)) {
      expect(reports, file).toEqual(expect.arrayContaining(RULES.map((rule) => `${rule}: error`)));
    }
  }, 60_000);

  it("report neither without the domain set by hand, as React's catalog version isn't read", () => {
    for (const [file, reports] of reportsIn(scratchDir(), false)) {
      expect(
        reports.filter((report) => RULES.some((rule) => report.startsWith(`${rule}:`))),
        file,
      ).toEqual([]);
    }
  }, 60_000);
});
