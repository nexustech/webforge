// Each page's file, as the site build writes it (#2637).
import type { BundledFile, SiteSnapshot } from "@webforge/model";
import type { ComponentLibrary, ResolvedImage } from "@webforge/site-components";
import { feedLinks } from "../blog-pages.js";
import { iconLinks, pageDocument, type SiteIcon } from "../html.js";
import { minifiedHtml } from "../minify.js";
import { toBundled } from "../site-code.js";
import { pageTitle, shareTags, withYear } from "../site-files.js";
import { structuredData } from "../structured-data.js";
import { showsBackToTop, text } from "./shared.js";
import type { BuildState, DrawnPage, PageExtras } from "./types.js";

/** Each page's document: its regions in the page, with its head, scripts and stylesheets. */
export async function pageFiles(
  state: BuildState,
  site: SiteSnapshot,
  library: ComponentLibrary,
  rendered: readonly DrawnPage[],
  made: {
    readonly cssPath: string;
    readonly customCssPath: string | undefined;
    readonly scriptPath: string | undefined;
    readonly customJsPath: string | undefined;
    readonly bundled: readonly BundledFile[];
    readonly icons: readonly SiteIcon[];
    readonly shareImages: ReadonlyMap<string, string>;
    readonly images: ReadonlyMap<string, ResolvedImage>;
    readonly extras: PageExtras;
    readonly minify: boolean;
    readonly year: number;
  },
): Promise<void> {
  const { files, warnings } = state;
  const { cssPath, customCssPath, scriptPath, customJsPath, bundled, icons, shareImages, images } =
    made;
  const { backToTop, lightbox, consent, enlarges } = made.extras;
  const { minify, year } = made;
  for (const entry of rendered) {
    const page = {
      language: site.language,
      theme: site.theme.preset,
      title: pageTitle(site, entry.page),
      description: entry.page.description,
      stylesheet: `${entry.prefix}${cssPath}`,
      ...(customCssPath === undefined
        ? {}
        : { customStylesheet: `${entry.prefix}${customCssPath}` }),
      script: scriptPath === undefined ? undefined : `${entry.prefix}${scriptPath}`,
      ...(customJsPath === undefined ? {} : { customScript: `${entry.prefix}${customJsPath}` }),
      ...(site.code === undefined
        ? {}
        : {
            customHead: toBundled(bundled, entry.prefix)(site.code.head),
            customBodyEnd: toBundled(bundled, entry.prefix)(site.code.bodyEnd),
          }),
      header: entry.header,
      main: entry.main,
      mainColumn: entry.mainColumn,
      footer: entry.footer,
      ...(enlarges(entry) ? { lightbox } : {}),
      ...(showsBackToTop(site, entry.page) ? { backToTop } : {}),
      ...(consent === undefined ? {} : { consent }),
      // The favicon set's links first (3.4); 3.5's share and search tags follow them.
      head: [
        ...iconLinks(icons, entry.prefix),
        // Each Blog's feed, for browsers and feed readers to find from any page (6.10b).
        ...feedLinks(site, entry.prefix),
        ...shareTags({
          site,
          page: entry.page,
          prefix: entry.prefix,
          shareImage: shareImages.get(entry.page.path),
          manifest: icons.length > 0,
        }),
        // The business as structured data, from what the page shows (3.15, SEO-1).
        ...structuredData({
          site,
          page: entry.page,
          nodes: [
            ...(entry.page.hideHeader === true ? [] : site.layout.header),
            ...entry.page.doc.content,
            ...(entry.page.hideFooter === true ? [] : site.layout.footer),
          ],
          library,
          shareImage: shareImages.get(entry.page.path),
          // The logo's JPEG or PNG, which every reader of structured data takes (HF-1).
          logo: site.logo === undefined ? undefined : images.get(site.logo)?.src,
        }),
      ],
    };
    let html = pageDocument(page);
    if (minify) {
      try {
        html = await minifiedHtml(pageDocument(page, false));
      } catch {
        // HTML the minifier can't read (a broken tag in Custom Code): the page stays readable.
        warnings.push({ code: "not-minified", page: entry.page.path, detail: "" });
      }
    }
    files.set(`${entry.page.path}.html`, text.encode(withYear(html, year)));
  }
}
