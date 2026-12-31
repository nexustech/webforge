import type { HelpIndexPage, HelpLink } from "@webforge/help";
import { t } from "@webforge/i18n";
import INDEX from "./help-index.json";

/** What the editor's window knows of the help pages, without the pages (#3004). */
export type HelpIndex = {
  /** Every page, by id. */
  readonly pages: ReadonlyMap<string, HelpIndexPage>;
  /** The pages in the contents' order, then any the contents leave out. */
  readonly ordered: readonly HelpIndexPage[];
  /** The page and heading *Help for this element* opens, by component type (UX-24). */
  readonly elements: ReadonlyMap<string, Required<HelpLink>>;
};

/** `{appName}` in a page's title, summary or heading, as the app's name (`docs/branding.md`). */
export const withAppName = (text: string) => text.replaceAll("{appName}", t("app.name"));

/**
 * The index of the pages in `docs/help/`, which `pnpm help-index` writes and `pnpm help-check`
 * checks (#3004): all the editor's window needs of them, for Search Commands, the **?** buttons
 * and *Help for this element*. The Help window alone loads the pages.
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
    bundled = {
      ordered,
      pages: new Map(ordered.map((page) => [page.id, page])),
      elements: new Map(
        ordered.flatMap(({ id, elements }) =>
          elements.map(({ type, anchor }) => [type, { page: id, anchor }] as const),
        ),
      ),
    };
  }
  return bundled;
}
