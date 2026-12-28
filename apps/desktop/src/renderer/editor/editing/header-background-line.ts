import type { EditPanelField } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { expandSharedCopies, type PageId, type SiteDoc } from "@webforge/model";
import { type ComponentLibrary, joinedHeaderOf, shownHeaderIn } from "@webforge/site-components";
import { kindIn } from "@webforge/site-components/catalogue-data";
import { canvasLayout } from "../shared-layout.js";

/** What a Hero that opens its page says of the Header's **Background** (HH-1). */
export type HeaderBackgroundLine = {
  /** The Header the line selects. */
  readonly header: string;
  /**
   * Whether the Header is on this Hero now, as the canvas and the export draw it: every page follows
   * its own first section, but on the page's own colours the Header keeps its band (#1588).
   */
  readonly joined: boolean;
};

/**
 * The line a Hero that is its page's first section shows (HH-1), leading to the Header's
 * **Background**, which is set on the Header for every page: there is no second switch on the Hero.
 * `undefined` for any other element, a Hero further down, or a page whose Header is hidden. Kinds
 * are `library`'s, the site's (#2158).
 */
export function headerBackgroundLine(
  site: SiteDoc,
  pageId: PageId,
  nodeId: string | null | undefined,
  library: ComponentLibrary,
): HeaderBackgroundLine | undefined {
  const page = site.pages[pageId];
  if (page === undefined || nodeId == null) return undefined;
  // As the canvas draws the page: a Blog design's sections come between the Header and a post.
  const layout = canvasLayout(site, pageId);
  const at = shownHeaderIn(layout.header);
  const header = layout.header[at];
  if (header === undefined) return undefined;
  const content = expandSharedCopies(page.doc.content, site.sharedSections);
  const shown = layout.header
    .slice(at + 1)
    .concat(content)
    .find((node) => node.props.hidden !== true);
  // A section made to open a page (a Hero), by what its kind declares (#1995).
  if (shown === undefined || kindIn(library.components, shown.type)?.opensPage !== true)
    return undefined;
  if (shown.props.id !== nodeId) return undefined;
  const joined = joinedHeaderOf({ header: layout.header, content }, library, site.theme.looks);
  return { header: header.props.id, joined: joined?.section === nodeId };
}

/** Whether two lines say the same: the Edit panel draws again only when they don't. */
export function sameLine(
  a: HeaderBackgroundLine | undefined,
  b: HeaderBackgroundLine | undefined,
): boolean {
  if (a === undefined || b === undefined) return a === b;
  return a.header === b.header && a.joined === b.joined;
}

/** {@link headerBackgroundLine}'s line in the Edit panel: what it is now, and a button to change it. */
export function headerBackgroundField(
  line: HeaderBackgroundLine,
  select: (nodeId: string) => void,
): EditPanelField {
  return {
    kind: "action",
    name: "headerBackground",
    group: "style",
    // At the top of the Hero's own options, as the Header's setting is about where it opens.
    optionGroup: { id: "options", label: t("editPanel.optionGroup.options") },
    value: undefined,
    label: t("editPanel.headerBackground"),
    help: t(line.joined ? "editPanel.headerBackground.joined" : "editPanel.headerBackground.own"),
    button: t("editPanel.headerBackground.change"),
    run: () => select(line.header),
  };
}
