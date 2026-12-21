import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { lintDiagnostics } from "./lib/biome-plugin.js";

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
 * A component made once, when a panel registers, as `pnpm scaffold panel` writes it
 * (`tools/src/scaffold/panel.ts`), with the types it imports declared here.
 */
const REGISTERED = `interface EditorSession {
  readonly name: string;
}
interface PanelRegistry {
  register(panel: { id: string; slot: string; title: string; component: () => unknown }): () => void;
}

function PlantedPanel({ session }: { readonly session: EditorSession }) {
  return <p>{session.name}</p>;
}

/** Adds the Planted panel to the right column's bottom. Returns a function that removes it. */
export function registerPlantedPanel(panels: PanelRegistry, session: EditorSession): () => void {
  function Planted() {
    return <PlantedPanel session={session} />;
  }
  return panels.register({
    id: "planted",
    slot: "right.bottom",
    title: "Planted",
    component: Planted,
  });
}
`;

const PLANTED = {
  "domain-rules.tsx": DOMAIN_RULES,
  "nested.tsx": NESTED,
  "registered.tsx": REGISTERED,
} as const;

type Planted = keyof typeof PLANTED;

const FOLDERS = ["packages/site-components/src", "apps/desktop/src/renderer"] as const;

const DOMAIN = ["lint/security/noDangerouslySetInnerHtml", "lint/suspicious/noArrayIndexKey"];

/** Set by name in `biome.json`, as it isn't in the domain's recommended rules (#2697). */
const NESTED_RULE = "lint/correctness/noNestedComponentDefinitions";

/**
 * Makes `root` a checkout with the repository's `biome.json` (less its overrides' plugins, whose
 * files aren't there, and with `domains` as `keepDomains` says), React listed as every package
 * lists it, and each of {@link PLANTED} in each of {@link FOLDERS}. What Biome reports, by folder
 * and file, as `<category>: <severity>`: only an error fails `biome ci`.
 */
function reportsIn(
  root: string,
  keepDomains: boolean,
): Map<string, (file: Planted) => readonly string[]> {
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
  const paths = FOLDERS.flatMap((folder) =>
    Object.entries(PLANTED).map(([file, text]) => {
      mkdirSync(join(root, folder), { recursive: true });
      writeFileSync(join(root, folder, file), text);
      return `${folder}/${file}`;
    }),
  );
  const byPath = new Map<string, string[]>(paths.map((path) => [path, []]));
  for (const { category, severity, path } of lintDiagnostics(paths, root, root)) {
    byPath.get(path)?.push(`${category}: ${severity}`);
  }
  return new Map(
    FOLDERS.map((folder) => [folder, (file: Planted) => byPath.get(`${folder}/${file}`) ?? []]),
  );
}

/** The reports of `rules` among `reports`. */
function of(rules: readonly string[], reports: readonly string[]): string[] {
  return reports.filter((report) => rules.some((rule) => report.startsWith(`${rule}:`)));
}

describe("Biome's React rules (#2649)", () => {
  const scratchDir = tempDirFactory("react-lint-");

  it("fail `biome ci` on set HTML, an index key and a component defined in another's render", () => {
    for (const [folder, reports] of reportsIn(scratchDir(), true)) {
      expect(reports("domain-rules.tsx"), folder).toEqual(
        expect.arrayContaining(DOMAIN.map((rule) => `${rule}: error`)),
      );
      expect(of([NESTED_RULE], reports("nested.tsx")), folder).toEqual([`${NESTED_RULE}: error`]);
      // A panel's component made once when it registers, as the editor makes its panels, overlays
      // and field renderers (#2697): the rule passes it, as `docs/commands.md` says.
      expect(of([NESTED_RULE], reports("registered.tsx")), folder).toEqual([]);
    }
  }, 60_000);

  it("report the domain's rules only with the domain set by hand, as React's catalog version isn't read", () => {
    for (const [folder, reports] of reportsIn(scratchDir(), false)) {
      expect(of(DOMAIN, reports("domain-rules.tsx")), folder).toEqual([]);
      // A domain's rule that `biome.json` sets by name runs without the domain (#2697), so a change
      // to the domain setting can't turn it off.
      expect(of([NESTED_RULE], reports("nested.tsx")), folder).toEqual([`${NESTED_RULE}: error`]);
    }
  }, 60_000);
});
