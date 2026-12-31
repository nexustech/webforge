// The help pages' index (#3004): their titles, summaries, the headings the app's **?** buttons open
// and where each site component is explained, for the editor's window, which never loads the pages.
//
// Usage (the root "help-index" script, which then formats the file):
//   node --experimental-transform-types --no-warnings --import ./tools/src/ts-imports.ts tools/src/build-help-index.ts
//
// Run from the repository root, after changing a help page's title or summary, the README's
// contents, a heading a **?** or *Help for this element* opens, `help-links.json` or the site
// components (after `pnpm catalogue-data`). `pnpm help-check` fails while the file is out of date. A link to a page or heading that isn't there is refused, and nothing is written.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type HelpComponent,
  type HelpIndexPage,
  type HelpLink,
  helpComponentsOf,
  helpIndexOf,
  inContentsOrder,
  parseHelpContents,
  parseHelpPage,
} from "@webforge/help/pages";
import { messageOf } from "@webforge/tools/lib/run";

/** What the index is made from, and where it is, from the repository root. */
export const HELP_INDEX_PATHS = {
  pages: "docs/help",
  readme: "docs/help/README.md",
  links: "apps/desktop/src/renderer/help/help-links.json",
  catalogue: "packages/site-components/src/catalogue-data.json",
  index: "apps/desktop/src/renderer/help/help-index.json",
} as const;

/** What the help pages under `root` are made of and checked against, as they are now. */
export function helpSourcesIn(root: string): {
  /** Each page's file name and contents; not the README. */
  readonly files: readonly { readonly name: string; readonly text: string }[];
  /** The app's **?** links. */
  readonly links: readonly HelpLink[];
  readonly components: readonly HelpComponent[];
} {
  const folder = join(root, HELP_INDEX_PATHS.pages);
  const json = (path: string): unknown => JSON.parse(readFileSync(join(root, path), "utf8"));
  const links = json(HELP_INDEX_PATHS.links) as Record<string, { page: string; anchor?: string }>;
  const catalogue = json(HELP_INDEX_PATHS.catalogue) as {
    components: Parameters<typeof helpComponentsOf>[0];
  };
  return {
    files: readdirSync(folder)
      .filter((name) => name.endsWith(".md") && name !== "README.md")
      .toSorted()
      .map((name) => ({ name, text: readFileSync(join(folder, name), "utf8") })),
    links: Object.values(links),
    components: helpComponentsOf(catalogue.components),
  };
}

/** The index of the help pages under `root`, as they are now. Throws, saying what's wrong. */
export function helpIndexIn(root: string): readonly HelpIndexPage[] {
  const { files, links, components } = helpSourcesIn(root);
  const pages = files.map(({ text }) => parseHelpPage(text));
  const contents = parseHelpContents(readFileSync(join(root, HELP_INDEX_PATHS.readme), "utf8"));
  return helpIndexOf(
    inContentsOrder(new Map(pages.map((page) => [page.id, page])), contents),
    links,
    components,
  );
}

/** Writes the index of the help pages under `root`, or says why not and fails. */
export function main(root = process.cwd()): void {
  try {
    const index = helpIndexIn(root);
    writeFileSync(join(root, HELP_INDEX_PATHS.index), `${JSON.stringify(index, null, 2)}\n`);
  } catch (error) {
    console.error(messageOf(error));
    process.exitCode = 1;
  }
}

if (import.meta.main) {
  main();
}
