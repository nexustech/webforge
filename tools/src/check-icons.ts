// One icon, one meaning (docs/ui-rules.md §9.3, #1753): the editor's icons and the site
// components' are held to the table in docs/extending.md, _Icons_.
//
// Usage (the root "icons-check" script, part of `pnpm check:static`):
//   node tools/src/check-icons.ts
//
// It fails when a file draws an icon the table doesn't give it, when a row is out of date, when an
// icon has two rows, and when two kinds of section or element share an icon, or one has the
// editor's and the icon's row doesn't name it. It can't tell what an icon means: a file already in
// a row can still use the icon for something else, which a review has to see.
//
// This file has no relative imports so Node can run it directly with type stripping.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkFolders } from "@webforge/tools/lib/files";
import { lucideExports } from "@webforge/tools/lib/lucide";

/** The folders whose files draw the editor's icons. */
const FOLDERS = ["apps/desktop/src", "packages/editor-ui/src", "packages/engine/src"];

/** Names the icons of the kinds with none of their own, which `componentIcon` gives. */
const FALLBACKS = "packages/site-components/src/component-label.ts";

const CATALOGUE = "packages/site-components/src/catalogue-data.json";
const TABLE = "docs/extending.md";

/** What a row's _Where_ says for an icon that means the same in every program. */
const ANYWHERE = "Anywhere";

/** One row of the table. */
export type IconRow = {
  /** Lucide's current name for it. */
  readonly icon: string;
  readonly meaning: string;
  /** The files that draw it, each by the end of its path; undefined for one that may be anywhere. */
  readonly files: readonly string[] | undefined;
  /** The kind of section or element that has it too, by its name in the Add panel. */
  readonly kind: string | undefined;
};

/** An icon a file draws. */
export type IconUse = { readonly icon: string; readonly file: string };

/** A kind of section or element, or a preset of one, and its icon. */
export type IconKind = { readonly label: string; readonly icon: string };

/** The rows of the table under `## Icons` in `markdown`. */
export function iconRows(markdown: string): IconRow[] {
  const section = markdown.split(/^## /m).find((part) => /^Icons\r?\n/.test(part));
  if (section === undefined) throw new Error(`${TABLE} has no "## Icons"`);
  return section.split(/\r?\n/).flatMap((line) => {
    const cells = line.split("|").map((cell) => cell.trim());
    const icon = /^`([a-z0-9-]+)`$/.exec(cells[1] ?? "")?.[1];
    if (icon === undefined) return [];
    const [, , meaning = "", where = "", kind = ""] = cells;
    return [
      {
        icon,
        meaning,
        files:
          where === ANYWHERE
            ? undefined
            : [...where.matchAll(/`([^`]+)`/g)].flatMap(([, file]) =>
                file === undefined ? [] : [file],
              ),
        kind: kind === "" ? undefined : kind,
      },
    ];
  });
}

/** What a file imports from `lucide-react`, types aside, by the names Lucide exports. */
export function importedIcons(source: string): string[] {
  return [...source.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']lucide-react["']/g)].flatMap(
    ([, names = ""]) =>
      names
        .split(",")
        .map((name) => name.trim())
        .filter((name) => name !== "" && !name.startsWith("type "))
        .map((name) => name.split(/\s+as\s+/)[0] ?? name),
  );
}

/** Whether a file is checked: the app's own, not its tests or stories. */
export const isCheckedFile = (name: string): boolean =>
  /\.tsx?$/.test(name) && !/\.(test|stories|d|test-helper)\.tsx?$/.test(name);

/** Whether `file` is the one a row names by the end of its path. */
const isNamed = (file: string, name: string) => file === name || file.endsWith(`/${name}`);

/** What's wrong between the table's `rows`, the icons files draw (`uses`) and the `kinds`'. */
export function iconProblems(
  rows: readonly IconRow[],
  uses: readonly IconUse[],
  kinds: readonly IconKind[],
  known: ReadonlySet<string>,
): string[] {
  const problems: string[] = [];
  const byIcon = new Map<string, IconRow>();
  for (const row of rows) {
    const { icon, meaning, files = [] } = row;
    if (!known.has(icon)) problems.push(`${icon}: Lucide has no icon of that name now`);
    if (byIcon.has(icon)) problems.push(`${icon}: has two rows, so two meanings`);
    byIcon.set(icon, row);
    if (meaning === "") problems.push(`${icon}: its row says no meaning`);
    const drawnIn = uses.filter((use) => use.icon === icon).map((use) => use.file);
    if (drawnIn.length === 0) problems.push(`${icon}: nothing draws it now: take its row out`);
    for (const name of files) {
      const named = drawnIn.filter((file) => isNamed(file, name));
      if (drawnIn.length > 0 && named.length === 0) {
        problems.push(`${icon}: ${name} doesn't draw it now: take it out of the row`);
      }
      if (named.length > 1) {
        problems.push(`${icon}: ${name} is ${named.join(" and ")}: name each by more of its path`);
      }
    }
  }
  for (const { icon, file } of uses) {
    const row = byIcon.get(icon);
    if (row === undefined) {
      problems.push(`${icon}: ${file} draws it and it has no row: give it one, with its meaning`);
    } else if (row.files !== undefined && !row.files.some((name) => isNamed(file, name))) {
      problems.push(
        `${icon}: ${file} draws it. It means "${row.meaning}": use another icon, or add the file to its row if that's what it means there`,
      );
    }
  }
  const kindOf = new Map<string, string>();
  for (const { icon, label } of kinds) {
    const other = kindOf.get(icon);
    if (other !== undefined) problems.push(`${icon}: both ${other} and ${label} have it`);
    kindOf.set(icon, label);
    const row = byIcon.get(icon);
    if (row !== undefined && row.kind !== label) {
      problems.push(`${icon}: ${label} has it, and in the editor it means "${row.meaning}"`);
    }
  }
  for (const { icon, kind } of rows) {
    if (kind !== undefined && kindOf.get(icon) !== kind) {
      problems.push(`${icon}: its row says ${kind} has it, which it doesn't`);
    }
  }
  return problems;
}

/** The kinds in `catalogue`, the site components' data, and their presets, with their icons. */
export function catalogueKinds(catalogue: string): IconKind[] {
  const { components } = JSON.parse(catalogue) as {
    readonly components: Readonly<
      Record<string, IconKind & { readonly presets?: readonly IconKind[] }>
    >;
  };
  return Object.values(components).flatMap((kind) => [kind, ...(kind.presets ?? [])]);
}

/** Every icon the editor's files under `root` draw, by its current name. */
export async function iconUses(root: string): Promise<IconUse[]> {
  const exported = await lucideExports();
  const drawn = checkFolders(
    FOLDERS.map((folder) => join(root, folder)),
    root,
    isCheckedFile,
    (source, file) =>
      importedIcons(source).map((name) => ({ icon: exported.get(name) ?? name, file })),
  );
  const fallbacks = readFileSync(join(root, FALLBACKS), "utf8").matchAll(/_ICON = "([^"]+)"/g);
  return [...drawn, ...[...fallbacks].map(([, icon = ""]) => ({ icon, file: FALLBACKS }))];
}

/** Checks the repository at `root`, telling the terminal; returns the exit code. */
export async function runCheck(root: string): Promise<number> {
  const problems = iconProblems(
    iconRows(readFileSync(join(root, TABLE), "utf8")),
    await iconUses(root),
    catalogueKinds(readFileSync(join(root, CATALOGUE), "utf8")),
    new Set((await lucideExports()).values()),
  );
  if (problems.length > 0) {
    console.error(
      [
        `One icon, one meaning: ${problems.length} problem(s) with the table in ${TABLE}, "Icons":`,
        ...problems.map((problem) => `  ${problem}`),
      ].join("\n"),
    );
    return 1;
  }
  console.log("Every icon has one meaning.");
  return 0;
}

if (import.meta.main) {
  process.exitCode = await runCheck(process.cwd());
}
