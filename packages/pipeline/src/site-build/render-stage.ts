// The site build's pages stage, and its page cache's key (#2637).
import { eachNode, type NodeDoc, type SitePage, type SiteSnapshot } from "@webforge/model";
import { type ComponentLibrary, renderPage } from "@webforge/site-components";
import { kindIn } from "@webforge/site-components/catalogue-data";
import { sha256 } from "@webforge/storage/hash";
import {
  type BuildWarning,
  type PageRenderFiles,
  pagePrefix,
  pageRender,
  type RenderSite,
  renderSiteOf,
} from "../export-context.js";
import { stopIfCancelled } from "./shared.js";
import type { BuildEvent, BuildState, DrawnPage, RenderedRegions } from "./types.js";

/** Each list of components without a `key` of its own, by a name for the page cache's key. */
const unkeyed = new WeakMap<ComponentLibrary, string>();
let unkeyedCount = 0;

/**
 * The name of `library` in the page cache's key (#2158): its `key`, or one of its own for as long
 * as the list lives, so a page drawn with another list is drawn again.
 */
function keyOfList(library: ComponentLibrary): string {
  if (library.key !== undefined) return `key:${library.key}`;
  let key = unkeyed.get(library);
  if (key === undefined) {
    key = `list:${unkeyedCount++}`;
    unkeyed.set(library, key);
  }
  return key;
}

/**
 * The page cache's key for every page of one build, before each page's own part (#1996): a hash of
 * all a page's render reads but the page, the {@link RenderSite}, the list of components it's
 * drawn with (#2158) and the files. A new field of the site or the files is in the key by being
 * there; one of the files that isn't written into `keyed` won't compile.
 */
export function renderKeyOf(
  site: RenderSite,
  library: ComponentLibrary,
  files: PageRenderFiles,
): string {
  const keyed: Record<keyof PageRenderFiles, unknown> = {
    images: [...files.images],
    missing: [...files.missing],
    documentPaths: [...files.documentPaths],
    bundled: files.bundled,
    thanksPage: files.thanksPage ?? null,
    cookieSettings: files.cookieSettings,
    // Forms are drawn for Netlify only in a build for it, each named across the site (4.2).
    netlifyForms: files.netlifyForms === undefined ? null : [...files.netlifyForms],
  };
  return sha256(JSON.stringify({ site, components: keyOfList(library), files: keyed }));
}

/**
 * What the site's own components drew for `nodes` (C5, #2163), for the page cache's key: a page is
 * drawn again when one of its own changes, and no other page is.
 */
function drawingsKey(nodes: readonly NodeDoc[], library: ComponentLibrary): string {
  const drawn: unknown[] = [];
  for (const { node } of eachNode(nodes)) {
    const of = kindIn(library.components, node.type)?.stored?.drawingOf;
    if (of !== undefined) drawn.push(of(node.props));
  }
  return drawn.length === 0 ? "" : JSON.stringify(drawn);
}

/** What the render stage draws pages with, beyond the site and its components. */
type RenderInputs = {
  readonly files: PageRenderFiles;
  /** The page cache of this kind of build, if it keeps one. */
  readonly pageCache: Map<string, RenderedRegions> | undefined;
  readonly preview: boolean;
  /** The pages to render: the site's all, or a picture's one (#2129). */
  readonly pages: readonly SitePage[];
  /** What the report says was left out of a page (`withoutLeftOut`), kept in no page cache. */
  readonly warningsOf: (page: SitePage) => readonly BuildWarning[];
};

/**
 * Whether a warning isn't in the report yet (#2791), `reported` being what is: one of the Header or
 * Footer, which each page showing it gives, or of a picture gone from Media, which can be a page's
 * share picture as well as on it. Every other warning is always new.
 */
function onceEach(reported: readonly BuildWarning[]): (warning: BuildWarning) => boolean {
  const lineOf = ({ code, page, place, detail }: BuildWarning) =>
    JSON.stringify([code, page, place, detail]);
  const lines = new Set(reported.map(lineOf));
  return (warning) => {
    if (warning.place === undefined && warning.code !== "missing-image") return true;
    const line = lineOf(warning);
    if (lines.has(line)) return false;
    lines.add(line);
    return true;
  };
}

/**
 * The pages stage: each page's Header, content and Footer, drawn by the one static renderer, or
 * taken from the page cache when nothing it reads has changed; with the regions to keep.
 */
export async function* renderStage(
  state: BuildState,
  site: SiteSnapshot,
  library: ComponentLibrary,
  inputs: RenderInputs,
): AsyncGenerator<
  BuildEvent,
  { readonly rendered: DrawnPage[]; readonly keptPages: Map<string, RenderedRegions> }
> {
  const { warnings, signal } = state;
  const { pageCache, preview, files, pages, warningsOf } = inputs;
  // What every page's render reads besides the page itself, once for the build (#1996).
  const renderSite = renderSiteOf(site);
  /** Renders `page`'s regions: its Header, content and Footer, as `pageRender` sets them up. */
  const render = (page: SitePage, prefix: string): RenderedRegions => {
    const { context, regions, imageIn, warnings } = pageRender(renderSite, page, prefix, files);
    // The one static renderer (ADR 0005), whose render functions the canvas draws with too.
    return { ...renderPage(regions, library, context, imageIn), warnings };
  };
  // No page cache (a picture's build, #2129): no keys to work out.
  const sharedKey = pageCache === undefined ? "" : renderKeyOf(renderSite, library, files);
  // A page links to the others and its files `../` per folder up. The "Page not found" page is
  // served at any missing address, folders deep too, so its links start at the site's root, `/`
  // (F-ED-20): never the web address, so it works on whatever host serves it (a host's own
  // address before the domain points there too). Not in a preview, which serves the site below a
  // path of its own.
  const rootPrefix = preview ? "" : "/";
  const prefixOf = (page: SitePage) => pagePrefix(page, rootPrefix);
  // After the page cache, whose pages keep their own warnings, so a build that draws none again
  // reports the same.
  const isNewLine = onceEach(warnings);
  // The Header's and Footer's own, once: a page that hides one is drawn again with it all the same.
  const shared = drawingsKey([...site.layout.header, ...site.layout.footer], library);
  const keptPages = new Map<string, RenderedRegions>();
  const rendered: DrawnPage[] = [];
  for (const [done, page] of pages.entries()) {
    stopIfCancelled(signal);
    yield { stage: "pages", done, total: pages.length };
    const prefix = prefixOf(page);
    const key =
      pageCache === undefined
        ? undefined
        : sha256(
            [
              sharedKey,
              prefix,
              JSON.stringify(page),
              shared,
              drawingsKey(page.doc.content, library),
            ].join("\n"),
          );
    const regions = (key === undefined ? undefined : pageCache?.get(key)) ?? render(page, prefix);
    if (key !== undefined) keptPages.set(key, regions);
    for (const warning of [...regions.warnings, ...warningsOf(page)]) {
      if (isNewLine(warning)) warnings.push(warning);
    }
    rendered.push({ ...regions, page, prefix });
  }
  return { rendered, keptPages };
}
