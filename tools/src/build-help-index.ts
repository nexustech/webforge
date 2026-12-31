// The help pages' index (#3004): their titles, summaries and the headings the app's **?** buttons
// open, for the start screen, Search Commands and those buttons, which never load the pages.
//
// Usage (the root "help-index" script, which then formats the file):
//   node --experimental-transform-types --no-warnings --import ./tools/src/ts-imports.ts tools/src/build-help-index.ts
//
// Run from the repository root, after changing a help page's title or summary, the README's
// contents, a heading a **?** opens or `help-links.json`. `pnpm help-check` fails while the file
// is out of date. A link to a page or heading that isn't there is refused, and nothing is written.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type HelpIndexPage,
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
  index: "apps/desktop/src/renderer/help/help-index.json",
} as const;

/** The index of the help pages under `root`, as they are now. Throws, saying what's wrong. */
export function helpIndexIn(root: string): readonly HelpIndexPage[] {
  const folder = join(root, HELP_INDEX_PATHS.pages);
  const pages = readdirSync(folder)
    .filter((name) => name.endsWith(".md") && name !== "README.md")
    .toSorted()
    .map((name) => parseHelpPage(readFileSync(join(folder, name), "utf8")));
  const contents = parseHelpContents(readFileSync(join(root, HELP_INDEX_PATHS.readme), "utf8"));
  const links = JSON.parse(readFileSync(join(root, HELP_INDEX_PATHS.links), "utf8")) as Record<
    string,
    { page: string; anchor?: string }
  >;
  return helpIndexOf(
    inContentsOrder(new Map(pages.map((page) => [page.id, page])), contents),
    Object.values(links),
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
