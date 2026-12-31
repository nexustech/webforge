import type { HelpIndexPage } from "@webforge/help";
import { t } from "@webforge/i18n";
import INDEX from "./help-index.json";

/** The help pages' titles, summaries and the headings a **?** opens, without the pages (#3004). */
export type HelpIndex = {
  /** Every page, by id. */
  readonly pages: ReadonlyMap<string, HelpIndexPage>;
  /** The pages in the contents' order, then any the contents leave out. */
  readonly ordered: readonly HelpIndexPage[];
};

/** `{appName}` in a page's title, summary or heading, as the app's name (`docs/branding.md`). */
export const withAppName = (text: string) => text.replaceAll("{appName}", t("app.name"));

/**
 * The index of the pages in `docs/help/`, which `pnpm help-index` writes and `pnpm help-check`
 * checks (#3004): all the start screen needs of them, for Search Commands and the **?** buttons.
 * Made once, the first time it's asked for.
 */
let bundled: HelpIndex | undefined;
export function bundledHelpIndex(): HelpIndex {
  if (bundled === undefined) {
    const ordered = INDEX.map((page) => ({
      ...page,
      title: withAppName(page.title),
      summary: withAppName(page.summary),
      headings: page.headings.map(({ anchor, text }) => ({ anchor, text: withAppName(text) })),
    }));
    bundled = { ordered, pages: new Map(ordered.map((page) => [page.id, page])) };
  }
  return bundled;
}
