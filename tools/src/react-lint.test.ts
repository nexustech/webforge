import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { lintDiagnostics } from "./lib/biome-plugin.js";
import { planFor } from "./scaffold.js";

// Biome's React rules run (#2649). Biome turns its `react` domain on only for a package whose
// dependencies list `react@>=16`, and every package here lists `"react": "catalog:"`, which it
// doesn't read as a version: so `biome.json` sets the domain by hand. These lint planted files in
// the site components and in the renderer, in a scratch checkout with the repository's own
// `biome.json`: one for each test, which tempDirFactory removes after it, pass or fail.

const repo = fileURLToPath(new URL("../..", import.meta.url));

/** `biome.json`, as far as this reads it: the rest is kept as it is. */
const configSchema = z.looseObject({
  linter: z.looseObject({ domains: z.record(z.string(), z.string()).optional() }),
  overrides: z.array(z.looseObject({ plugins: z.array(z.string()).optional() })).optional(),
});

/** Set HTML and an index key: two of the rules the `react` domain turns on. */
const DOMAIN_RULES = `export function Planted({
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

/** A component defined in another's render, which React makes afresh, state and all, each time. */
const NESTED = `export function Planted({ label }: { readonly label: string }) {
  function Label() {
    return <span>{label}</span>;
  }
  return <Label />;
}
`;

/**
 * A component made once, when a panel registers: the registration file `pnpm scaffold panel`
 * writes, from the scaffold's own plan, so it can't drift from what the scaffold writes.
 */
const REGISTERED = registrationFile();

function registrationFile(): string {
  const { files } = planFor("panel", "Planted", { root: repo, folder: "site" });
  const registration = Object.entries(files).find(([path]) =>
    path.endsWith("/register-planted-panel.tsx"),
  );
  if (registration === undefined) throw new Error("The panel scaffold wrote no registration file");
  return registration[1];
}

/**
 * Capitalised keys, as `docs/commands.md` describes them: functions under them at module level and
 * a plain value in a render pass, but the function under one in the render is reported: once.
 */
const KEYS = `const MOVES = { ArrowLeft: () => -1, ArrowRight: () => 1 };

export function Keys({ move }: { readonly move: (by: number) => void }) {
  const keys = { ArrowLeft: () => move(-1) };
  const steps = { ArrowLeft: -1 };
  return (
    <button
      type="button"
      onClick={() => move(MOVES.ArrowRight() + steps.ArrowLeft)}
      onKeyDown={() => keys.ArrowLeft()}
    />
  );
}
`;

const PLANTED = {
  "domain-rules.tsx": DOMAIN_RULES,
  "nested.tsx": NESTED,
  "registered.tsx": REGISTERED,
  "keys.tsx": KEYS,
} as const;

const FOLDERS = ["packages/site-components/src", "apps/desktop/src/renderer"] as const;

const DOMAIN = ["lint/security/noDangerouslySetInnerHtml", "lint/suspicious/noArrayIndexKey"];

/** Set by name in `biome.json`, as it isn't in the domain's recommended rules (#2697). */
const NESTED_RULE = "lint/correctness/noNestedComponentDefinitions";

/**
 * Makes `root` a checkout with the repository's `biome.json` (less its overrides' plugins, whose
 * files aren't there, and with `domains` as `keepDomains` says), React listed as every package
 * lists it, and each of {@link PLANTED} in each of {@link FOLDERS}. What Biome reports in a planted
 * file, as `<category>: <severity>`: only an error fails `biome ci`.
 */
function reportsIn(
  root: string,
  keepDomains: boolean,
): (folder: string, file: keyof typeof PLANTED) => readonly string[] {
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
  const paths: string[] = [];
  for (const folder of FOLDERS) {
    mkdirSync(join(root, folder), { recursive: true });
    for (const [file, text] of Object.entries(PLANTED)) {
      writeFileSync(join(root, folder, file), text);
      paths.push(`${folder}/${file}`);
    }
  }
  const byPath = new Map<string, string[]>();
  for (const { category, severity, path } of lintDiagnostics(paths, root, root)) {
    byPath.set(path, [...(byPath.get(path) ?? []), `${category}: ${severity}`]);
  }
  return (folder, file) => byPath.get(`${folder}/${file}`) ?? [];
}

/** The reports among `reports` that come from one of `rules`. */
function reportsOf(rules: readonly string[], reports: readonly string[]): string[] {
  return reports.filter((report) => rules.some((rule) => report.startsWith(`${rule}:`)));
}

describe("Biome's React rules (#2649)", () => {
  const scratchDir = tempDirFactory("react-lint-");

  it("fail `biome ci` on set HTML, an index key and a component defined in another's render", () => {
    // The scaffold still makes its panel's component inside the function that registers it, or the
    // registered.tsx case below would test nothing.
    expect(REGISTERED).toMatch(
      /export function registerPlantedPanel\([^)]*\)[^{]*\{\n {2}function Planted\(\) \{/,
    );
    const reports = reportsIn(scratchDir(), true);
    for (const folder of FOLDERS) {
      expect(reports(folder, "domain-rules.tsx"), folder).toEqual(
        expect.arrayContaining(DOMAIN.map((rule) => `${rule}: error`)),
      );
      expect(reportsOf([NESTED_RULE], reports(folder, "nested.tsx")), folder).toEqual([
        `${NESTED_RULE}: error`,
      ]);
      // A panel's component made once when it registers, as the editor makes its panels, overlays
      // and field renderers (#2697): the rule passes it, as `docs/commands.md` says.
      expect(reportsOf([NESTED_RULE], reports(folder, "registered.tsx")), folder).toEqual([]);
      expect(reportsOf([NESTED_RULE], reports(folder, "keys.tsx")), folder).toEqual([
        `${NESTED_RULE}: error`,
      ]);
    }
  }, 60_000);

  it("report the domain's rules only with the domain set by hand, as React's catalog version isn't read", () => {
    const reports = reportsIn(scratchDir(), false);
    for (const folder of FOLDERS) {
      expect(reportsOf(DOMAIN, reports(folder, "domain-rules.tsx")), folder).toEqual([]);
      // A domain's rule that `biome.json` sets by name runs without the domain (#2697), so a change
      // to the domain setting can't turn it off.
      expect(reportsOf([NESTED_RULE], reports(folder, "nested.tsx")), folder).toEqual([
        `${NESTED_RULE}: error`,
      ]);
    }
  }, 60_000);
});
