import {
  type ElementPlace,
  type NodeDoc,
  nodesDownTo,
  type PageId,
  type SiteDoc,
} from "@webforge/model";
import { evenPlaces } from "@webforge/site-check";
import { type PlaceFacts, withLook } from "@webforge/site-components";
import type { Catalogue } from "@webforge/site-components/catalogue-data";
import type { EditorSession } from "./editor-session.js";
import type { FieldTarget } from "./field-target.js";

/**
 * Where `target` is kept: the Header or Footer, a shared section, a Blog's design, or the page shown
 * (#670).
 */
const placeOf = (target: FieldTarget, pageId: PageId): ElementPlace =>
  target.region ?? target.inCopy?.shared.id ?? target.design?.collection ?? pageId;

type Evens = ReturnType<typeof evenPlaces>;

/** Where each site has its sections: worked out once, as every colour field asks as it's drawn. */
const known = new WeakMap<SiteDoc, { readonly catalogue: Catalogue; readonly evens: Evens }>();

function evensIn(site: SiteDoc, catalogue: Catalogue): Evens {
  const had = known.get(site);
  if (had?.catalogue === catalogue) return had.evens;
  const evens = evenPlaces({ site, catalogue });
  known.set(site, { catalogue, evens });
  return evens;
}

/** The items from the section `target` is in down to it. */
export const nodesTo = (site: SiteDoc, pageId: PageId, target: FieldTarget): readonly NodeDoc[] =>
  nodesDownTo(site, placeOf(target, pageId), target.node.props.id);

/**
 * {@link nodesTo}, and whether the theme stripes that one: in
 * each place a shared section or a design is, as Site Check measures it.
 */
export function placed(
  session: Pick<EditorSession, "catalogue">,
  site: SiteDoc,
  pageId: PageId,
  target: FieldTarget,
): { readonly nodes: readonly NodeDoc[]; readonly evens: ReturnType<Evens> } {
  const nodes = nodesTo(site, pageId, target);
  return { nodes, evens: evensIn(site, session.catalogue())(nodes[0]) };
}

/** What `textDownTo` and `itemClassGroups` read of the site, each item with its kind's look. */
export const placeFacts = (
  session: Pick<EditorSession, "catalogue">,
  theme: Pick<SiteDoc["theme"], "looks">,
): PlaceFacts => ({
  componentOf: (type) => session.catalogue()[type],
  valuesOf: (node) => withLook(node.props, node.type, theme.looks),
});
