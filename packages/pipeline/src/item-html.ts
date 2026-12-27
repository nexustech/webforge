import { DOCUMENT_EXTENSIONS, isChildList, type NodeDoc, type SiteSnapshot } from "@webforge/model";
import {
  type ComponentLibrary,
  inFooterColumn,
  leftOutBy,
  pageContexts,
  renderNodesToHtml,
  withoutAnimations,
} from "@webforge/site-components";
import { pagePrefix, pageRender, renderSiteOf } from "./export-context.js";
import { formatHtml } from "./html.js";
import { plannedImage, withoutWindowWide } from "./images.js";
import { withoutLeftOut } from "./site-build/left-out.js";
import { withThanksPage } from "./thanks-page.js";

/** A page's regions, as `renderPage` draws them. */
const REGIONS = ["header", "content", "footer"] as const;

/** The node `id` among `nodes`, at any depth. */
function findNode(nodes: readonly NodeDoc[], id: string): NodeDoc | undefined {
  return locate(nodes, id, () => false)?.node;
}

/**
 * The node `id` among `nodes`, at any depth, and whether the export leaves it out: one that `out`
 * says it does, itself or inside something that is.
 */
function locate(
  nodes: readonly NodeDoc[],
  id: string,
  out: (node: NodeDoc) => boolean,
  inOut = false,
): { readonly node: NodeDoc; readonly leftOut: boolean } | undefined {
  for (const node of nodes) {
    const leftOut = inOut || out(node);
    if (node.props.id === id) return { node, leftOut };
    for (const value of Object.values(node.props)) {
      if (!isChildList(value)) continue;
      const found = locate(value, id, out, leftOut);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

/**
 * Item `nodeId` on page `pageId` (in its content, or the Header or Footer it shows) as the export
 * writes it, readable as the export's HTML is (X4): Advanced mode's CSS tab (3.14). It renders with
 * the export's own context (`pageRender`), so links, the menu, bindings, looks and Custom Code are
 * the export's. Images are named and sized from their size in Media (`sizes`, by Media id; see
 * `plannedImage`), as nothing is encoded here. `""` for an item the export leaves out: hidden in
 * Layers or of a component it can't draw, itself or inside something that is, or in a Header or
 * Footer the page hides; `undefined` when the page or the item isn't there.
 */
export function itemHtml(
  snapshot: SiteSnapshot,
  library: ComponentLibrary,
  sizes: ReadonlyMap<string, { readonly width: number; readonly height: number }>,
  pageId: string,
  nodeId: string,
): string | undefined {
  const { site, thanksPage } = withThanksPage(withoutLeftOut(snapshot, library).site, library);
  const page = site.pages.find((each) => each.id === pageId);
  if (page === undefined) return undefined;
  // Where the item is, as the site keeps it: in a Header or Footer the page hides, or hidden in
  // Layers (F-ED-12) or of a component it can't draw, itself or inside something that is, the
  // export writes nothing of it. The page is the export's own only where the site has none.
  const out = (node: NodeDoc) =>
    node.props.hidden === true || leftOutBy(library.components, node) !== undefined;
  const { content } = (snapshot.pages.find((each) => each.id === pageId) ?? page).doc;
  const header = locate(snapshot.layout.header, nodeId, out);
  const footer = locate(snapshot.layout.footer, nodeId, out);
  const where = header ?? locate(content, nodeId, out) ?? footer;
  if (where === undefined) return undefined;
  const leftOut =
    where.leftOut ||
    (header !== undefined && page.hideHeader === true) ||
    (where === footer && page.hideFooter === true);
  if (leftOut) return "";
  const planned = new Map(
    site.media.flatMap((item) => {
      const size = sizes.get(item.id);
      return size === undefined ? [] : [[item.id, plannedImage(item, size)] as const];
    }),
  );
  // Drawn alone, an item inside a section doesn't know how wide the section lets it be: its `sizes`
  // can be wider than the export's, and it could name the file for across the window where the
  // export makes none (#2812). So only a section itself may name it.
  const isSection = [site.layout.header, page.doc.content, site.layout.footer].some((nodes) =>
    nodes.some((each) => each.props.id === nodeId),
  );
  const images = isSection ? planned : withoutWindowWide(planned);
  const documentPaths = new Map(
    (site.documents ?? []).map((item) => [
      item.id as string,
      `files/${item.name}.${DOCUMENT_EXTENSIONS[item.mimeType]}`,
    ]),
  );
  const { context, regions } = pageRender(renderSiteOf(site), page, pagePrefix(page, "/"), {
    images,
    missing: new Set(),
    documentPaths,
    bundled: site.code?.bundled ?? [],
    thanksPage,
    cookieSettings: site.analytics?.consentBanner === true,
  });
  const found = REGIONS.flatMap((region) => {
    const node = findNode(regions[region], nodeId);
    return node === undefined ? [] : [{ region, node }];
  })[0];
  if (found === undefined) return undefined;
  const { region, node } = found;
  // Drawn as `renderPage` draws its region (#2322), where only a page's own sections follow the
  // theme's Animations (#2183): not one inside a section, drawn here alone.
  const contexts = pageContexts(regions, library, context);
  const own = regions.content.some((each) => each.props.id === nodeId);
  const drawn =
    region === "content" && !own ? withoutAnimations(contexts.content) : contexts[region];
  const heldBy = regions[region].find(
    (each) => each.props.id !== nodeId && findNode([each], nodeId) !== undefined,
  );
  const html = renderNodesToHtml(
    [node],
    library,
    drawn,
    // Told of the text around it by what holds it (#2974); and a section in a Footer column in its column form, as the export draws it there (5.39).
    {
      inFooterColumn: region === "footer" && inFooterColumn(regions.footer, nodeId),
      ...(heldBy === undefined ? {} : { heldBy }),
    },
  );
  return html === "" ? "" : formatHtml(html);
}
