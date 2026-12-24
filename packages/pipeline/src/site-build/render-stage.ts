// The site build's pages stage, and its page cache's key (#2637).
import type { SitePage, SiteSnapshot } from "@webforge/model";
import { type ComponentLibrary, isDrawn, renderPage } from "@webforge/site-components";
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

/** What the render stage draws pages with, beyond the site and its components. */
type RenderInputs = {
  readonly files: PageRenderFiles;
  /** The page cache of this kind of build, if it keeps one. */
  readonly pageCache: Map<string, RenderedRegions> | undefined;
  readonly preview: boolean;
  /** The pages to render: the site's all, or a picture's one (#2129). */
  readonly pages: readonly SitePage[];
};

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
  const { pageCache, preview, files, pages } = inputs;
  // What every page's render reads besides the page itself, once for the build (#1996).
  const renderSite = renderSiteOf(site);
  /** Renders `page`'s regions: its Header, content and Footer, as `pageRender` sets them up. */
  const render = (page: SitePage, prefix: string): RenderedRegions => {
    const { context, regions, warnings } = pageRender(renderSite, page, prefix, files);
    // An element of a component this list lacks is left out, and said so on its page (#2158):
    // once, however many it has, as the report names the page. One of the site's own components
    // not drawn yet (C1) is said so by its name, once a page.
    let leftOut = false;
    const notReady = new Set<string>();
    // The one static renderer (ADR 0005), whose render functions the canvas draws with too.
    const drawn = renderPage(regions, library, context, (node) => {
      const def = kindIn(library.components, node.type);
      if (def === undefined || isDrawn(def)) leftOut = true;
      else notReady.add(def.label);
    });
    const found: BuildWarning[] = [
      ...warnings,
      ...(leftOut ? [{ code: "item-left-out" as const, page: page.path, detail: "" }] : []),
      ...[...notReady].map((name) => ({
        code: "item-not-ready" as const,
        page: page.path,
        detail: name,
      })),
    ];
    return { ...drawn, warnings: found };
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
  const keptPages = new Map<string, RenderedRegions>();
  const rendered: DrawnPage[] = [];
  for (const [done, page] of pages.entries()) {
    stopIfCancelled(signal);
    yield { stage: "pages", done, total: pages.length };
    const prefix = prefixOf(page);
    const key =
      pageCache === undefined
        ? undefined
        : sha256(`${sharedKey}\n${prefix}\n${JSON.stringify(page)}`);
    const regions = (key === undefined ? undefined : pageCache?.get(key)) ?? render(page, prefix);
    if (key !== undefined) keptPages.set(key, regions);
    warnings.push(...regions.warnings);
    rendered.push({ ...regions, page, prefix });
  }
  return { rendered, keptPages };
}
