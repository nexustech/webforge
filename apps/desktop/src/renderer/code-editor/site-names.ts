import {
  anchorsIn,
  expandSharedCopies,
  type PageId,
  type SiteDoc,
  type Theme,
} from "@webforge/model";
import type { UsedSelectors } from "@webforge/site-check";
import { themeCss } from "@webforge/themes";
import type { EditorSession } from "../editor/editor-session.js";
import { collectSelectors, selectorsCollected, siteSelectors } from "../editor/site-css.js";
import { IDLE_MARGIN_MS, whenIdle } from "../editor/when-idle.js";

/**
 * What the code editor suggests of the site (CT-8, 6.8): the theme's CSS variables, the classes and
 * anchors the site has, and every class its styles support (2.18's catalogue).
 */
export type SiteNames = {
  /** The theme's variables, `--color-primary`, without duplicates. */
  readonly variables: readonly string[];
  /** The classes the site's pages have, first, then the catalogue's. */
  readonly classes: readonly string[];
  /** The anchors of the site's sections, as ids. */
  readonly ids: readonly string[];
};

/** The classes the site's styles support and Tailwind's variables, once they have come (2.18). */
type ClassNames = {
  readonly classes: readonly string[];
  readonly variables?: readonly string[];
};

/**
 * The CSS variables `css` defines (`--brand: …`), in its order, each once. A name starts only where
 * none is under way, so `.card--big:hover` defines none, and a long run of hyphens is read once.
 */
export const variablesIn = (css: string) => [...new Set(css.match(/(?<![\w-])--[\w-]+(?=\s*:)/g))];

/** Each theme's variables, worked out once. */
const variablesOfTheme = new WeakMap<Theme, readonly string[]>();

/** The CSS variables `theme` defines, in the order its CSS defines them. */
export function themeVariables(theme: Theme): readonly string[] {
  const kept = variablesOfTheme.get(theme);
  if (kept !== undefined) return kept;
  const variables = variablesIn(themeCss(theme));
  variablesOfTheme.set(theme, variables);
  return variables;
}

/** A class name a selector can have as it is: no variant (`md:`) or brackets to escape. */
const PLAIN_CLASS = /^-?[a-z_][\w-]*$/i;

/** What the editor's suggestions and checks read of the site (6.8). */
type SiteFacts = {
  /** What it suggests. */
  readonly names: SiteNames;
  /**
   * The classes and ids the site's pages have, for the rules that match nothing: none until every
   * page has been read, as one not read yet may have them.
   */
  readonly used?: UsedSelectors | undefined;
};

/**
 * The anchors a link on page `pageId` can go to as `#hours`: its own, its shared sections' copies'
 * (`hours-2`), the Header's and the Footer's. Another page's needs that page's address too.
 */
export function pageAnchors(site: SiteDoc, pageId: PageId): string[] {
  const anchors = anchorsIn([...site.layout.header, ...site.layout.footer]);
  const page = site.pages[pageId];
  if (page !== undefined) {
    anchorsIn(expandSharedCopies(page.doc.content, site.sharedSections), anchors);
  }
  return [...anchors].sort();
}

/**
 * What the editor suggests of `site`, with the classes and ids `used` on it, and `catalogue`'s
 * classes and Tailwind's variables once it has come:
 * - the variables the site's styles define: the theme's first, then Tailwind's (`--text-xl`);
 * - the site's own classes first, then the catalogue's, plain names only, as `md:flex` or
 *   `[&_a]:underline` would need escaping in a selector;
 * - every anchor a link can go to: the pages', their shared sections' copies (`hours-2`), the
 *   Header's and the Footer's.
 */
function namesOf(site: SiteDoc, used: UsedSelectors, catalogue: ClassNames | undefined): SiteNames {
  const anchors = anchorsIn([...site.layout.header, ...site.layout.footer]);
  for (const page of Object.values(site.pages)) {
    anchorsIn(expandSharedCopies(page.doc.content, site.sharedSections), anchors);
  }
  const plain = (name: string) => PLAIN_CLASS.test(name);
  return {
    variables: [...new Set([...themeVariables(site.theme), ...(catalogue?.variables ?? [])])],
    classes: [
      ...new Set([
        ...[...used.classes].filter(plain).sort(),
        ...(catalogue?.classes ?? []).filter(plain),
      ]),
    ],
    ids: [...anchors].sort(),
  };
}

/** What the editor reads of the open site, as it is when it asks. */
export type SiteFactsReader = {
  /** The facts as they are now, without waiting: some are missing while pages are still to read. */
  read(catalogue: ClassNames | undefined): SiteFacts;
  /** Calls `then` each time every page has been read; returns how to stop. */
  subscribe(then: () => void): () => void;
};

/**
 * Reads the open site for the code editor (#1223). A page is drawn to know its classes, 1.2 s for
 * all of a site of 200 pages, which would hold up the letter that asked. So the pages not read yet
 * are read a few at a time while the window is idle, and until then the editor suggests what it knew
 * before, or what's been read so far. They're worked out again only when what they're made of
 * changes, which typing in the stylesheet doesn't.
 */
export function createSiteFacts(
  session: Pick<EditorSession, "history" | "library">,
  idle: typeof whenIdle = whenIdle,
): SiteFactsReader {
  const waiting = new Set<() => void>();
  let known: (SiteFacts & { readonly made: readonly unknown[] }) | null = null;
  let reading = false;
  const readNext = (deadline?: IdleDeadline) => {
    const site = session.history.document.getState();
    // One page each time even in a busy window, never all that's left: that's the wait this avoids.
    let more = true;
    try {
      do more = collectSelectors(site, session);
      while (more && (deadline?.timeRemaining() ?? 0) > IDLE_MARGIN_MS);
    } catch {
      // A page that can't be drawn: its classes stay unknown, and the canvas says so where it's shown.
      reading = false;
      return;
    }
    if (more) {
      idle(readNext);
      return;
    }
    reading = false;
    for (const then of waiting) then();
  };
  return {
    read(catalogue) {
      const site = session.history.document.getState();
      const { pages, layout, sharedSections, collections, theme } = site;
      const made = [pages, layout, sharedSections, collections, theme, session.library, catalogue];
      if (known?.made.every((part, index) => part === made[index]) === true) return known;
      if (selectorsCollected(site, session)) {
        const used = siteSelectors(site, session);
        known = { made, used, names: namesOf(site, used, catalogue) };
        return known;
      }
      if (!reading) {
        reading = true;
        idle(readNext);
      }
      // Only the pages' classes wait: those known before, or what's been read so far.
      const used = known?.used ?? siteSelectors(site, session, { collectedOnly: true });
      return { names: namesOf(site, used, catalogue) };
    },
    subscribe(then) {
      waiting.add(then);
      return () => waiting.delete(then);
    },
  };
}
