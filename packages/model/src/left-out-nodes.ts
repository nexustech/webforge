import type { NodeDoc } from "./documents.js";
import { withChildLists } from "./node-tree.js";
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
    const left = withChildLists(node, (children) => withoutNodes(children, leaves, gone));
    if (left !== node) changed = true;
    kept.push(left);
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
  const sharedSection = ({ id, section }: SharedSection): NodeDoc => {
    const [left] = withoutNodes([section], leaves);
    if (left !== undefined) return left;
    gone.add(id);
    return { ...section, props: { ...section.props, hidden: true } };
  };
  const takenOut = (node: NodeDoc) =>
    isSharedCopy(node) ? gone.has(node.props.sharedSectionId) : leaves(node);
  return withElementLists(site, sharedSection, (nodes) => withoutNodes(nodes, takenOut));
}

/** The elements taken out of a {@link SiteSnapshot}, by where they were: a page's by its path. */
type NodesLeftOut = {
  readonly header: readonly NodeDoc[];
  readonly footer: readonly NodeDoc[];
  readonly pages: ReadonlyMap<string, readonly NodeDoc[]>;
};

/**
 * `site`, a build's copy, without the elements that `leaves` takes out, and which those were. A
 * page's elements hold its shared sections' and its Blog's design's already. `site` itself when nothing goes.
 */
export function snapshotWithout(
  site: SiteSnapshot,
  leaves: Leaves,
): { readonly site: SiteSnapshot; readonly leftOut: NodesLeftOut } {
  const leftOut = { header: [] as NodeDoc[], footer: [] as NodeDoc[], pages: new Map() };
  const list = (nodes: readonly NodeDoc[], gone: NodeDoc[]) =>
    withoutNodes(nodes, leaves, (node) => gone.push(node)) as NodeDoc[];
  const header = list(site.layout.header, leftOut.header);
  const footer = list(site.layout.footer, leftOut.footer);
  const pages = site.pages.map((page): SitePage => {
    const gone: NodeDoc[] = [];
    const content = list(page.doc.content, gone);
    if (gone.length === 0) return page;
    leftOut.pages.set(page.path, gone);
    return { ...page, doc: { ...page.doc, content } };
  });
  if (leftOut.header.length + leftOut.footer.length + leftOut.pages.size === 0) {
    return { site, leftOut };
  }
  return { site: { ...site, layout: { ...site.layout, header, footer }, pages }, leftOut };
}
