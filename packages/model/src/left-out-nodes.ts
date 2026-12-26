import type { NodeDoc } from "./documents.js";
import { childListsOf } from "./node-tree.js";
import { isSharedCopy, type SharedSection } from "./shared-sections.js";
import type { SiteDoc } from "./site-doc.js";
import { withElementLists } from "./site-elements.js";
import type { SitePage, SiteSnapshot } from "./site-snapshot.js";

// Taking elements out of a site before a build or Site Check reads it (#2791). Which ones is the
// caller's to say (`leaves`), as only it has the site's list of components.

/** Whether an element is taken out, with everything in it. */
type Leaves = (node: NodeDoc) => boolean;

/**
 * `nodes` without those that `leaves` takes out, at any depth, each with everything in it, telling
 * `gone` of each. An element set to Don't publish is kept as it is, with everything in it: it's off
 * the website by the person's choice, and every reader passes over it. `nodes` themselves when
 * nothing goes, and an element nothing in goes from is kept too.
 */
export function withoutNodes(
  nodes: readonly NodeDoc[],
  leaves: Leaves,
  gone?: (node: NodeDoc) => void,
): readonly NodeDoc[] {
  let changed = false;
  const kept: NodeDoc[] = [];
  for (const node of nodes) {
    if (node.props.hidden === true) {
      kept.push(node);
      continue;
    }
    if (leaves(node)) {
      changed = true;
      gone?.(node);
      continue;
    }
    let props: Record<string, unknown> | undefined;
    for (const [name, children] of childListsOf(node)) {
      const left = withoutNodes(children, leaves, gone);
      if (left === children) continue;
      props ??= { ...node.props };
      props[name] = left;
    }
    if (props !== undefined) changed = true;
    kept.push(props === undefined ? node : { ...node, props: props as NodeDoc["props"] });
  }
  return changed ? kept : nodes;
}

/**
 * `site` without the elements that `leaves` takes out, wherever they're kept. `leaves` is never
 * asked about a linked copy, whose type is in no list of components, but about the section it
 * shows: with that taken out, the copies pages show go. The section itself stays, as one set to
 * Don't publish, for a copy the person set so, which stays too. `site` itself when nothing goes.
 */
export function siteWithout(site: SiteDoc, leaves: Leaves): SiteDoc {
  const gone = new Set<string>();
  let sharedChanged = false;
  const sharedSections: Record<string, SharedSection> = {};
  for (const [id, entry] of Object.entries(site.sharedSections)) {
    const [section] = withoutNodes([entry.section], leaves);
    if (section === undefined) gone.add(id);
    const kept = section ?? {
      ...entry.section,
      props: { ...entry.section.props, hidden: true },
    };
    if (kept !== entry.section) sharedChanged = true;
    sharedSections[id] = kept === entry.section ? entry : { ...entry, section: kept };
  }
  const takenOut = (node: NodeDoc) =>
    isSharedCopy(node) ? gone.has(node.props.sharedSectionId) : leaves(node);
  return withElementLists(
    site,
    sharedChanged ? (sharedSections as SiteDoc["sharedSections"]) : site.sharedSections,
    (nodes) => withoutNodes(nodes, takenOut),
  );
}

/** An element taken out of a {@link SiteSnapshot}, and where it was: on a page, by its path. */
export type NodeLeftOut = {
  readonly node: NodeDoc;
  readonly on: "header" | "footer" | { readonly page: string };
};

/**
 * `site`, a build's copy, without the elements that `leaves` takes out, and which those were, the
 * Header's first, then the Footer's, then each page's. A page's elements hold its shared sections'
 * and its Blog's design's already. `site` itself when nothing goes.
 */
export function snapshotWithout(
  site: SiteSnapshot,
  leaves: Leaves,
): { readonly site: SiteSnapshot; readonly leftOut: readonly NodeLeftOut[] } {
  const leftOut: NodeLeftOut[] = [];
  const list = (nodes: readonly NodeDoc[], on: NodeLeftOut["on"]) =>
    withoutNodes(nodes, leaves, (node) => leftOut.push({ node, on })) as NodeDoc[];
  const header = list(site.layout.header, "header");
  const footer = list(site.layout.footer, "footer");
  const pages = site.pages.map((page): SitePage => {
    const content = list(page.doc.content, { page: page.path });
    return content === page.doc.content ? page : { ...page, doc: { ...page.doc, content } };
  });
  if (leftOut.length === 0) return { site, leftOut };
  return { site: { ...site, layout: { ...site.layout, header, footer }, pages }, leftOut };
}
