// The site build's styles stage (#2637).
import { cssVariablesUsed, type SiteSnapshot } from "@webforge/model";
import {
  backToTopHtml,
  consentBannerHtml,
  ENLARGE_ATTRIBUTE,
  singleLightboxHtml,
} from "@webforge/site-components";
import { buildSiteCss, classCandidates, type SiteCssOptions } from "../css.js";
import { BODY_CLASS, mainClass } from "../html.js";
import { minifiedCss } from "../minify.js";
import { drawnApart } from "../own-drawings.js";
import { exportStylesheet, PREVIEW_STYLESHEET } from "../preview-stylesheet.js";
import type { PipelineResources } from "../resources.js";
import { siteCodeCandidates } from "../site-code.js";
import { siteTextOf } from "../site-text.js";
import { contentHash, showsBackToTop, stopIfCancelled, text } from "./shared.js";
import type {
  BuildEvent,
  BuildRun,
  BuildState,
  DrawnPage,
  DrawnRegions,
  PageExtras,
} from "./types.js";

/**
 * The styles stage: one stylesheet compiled from the classes all the pages use, with the page
 * extras' (back to top, lightbox, consent banner), written under its name.
 */
export async function* styleStage(
  state: BuildState,
  site: SiteSnapshot,
  rendered: readonly DrawnPage[],
  options: {
    readonly analytics: SiteSnapshot["analytics"];
    readonly resources: PipelineResources;
    readonly caches: BuildRun["caches"];
    readonly preview: boolean;
    readonly minify: boolean;
  },
): AsyncGenerator<
  BuildEvent,
  { readonly cssOptions: SiteCssOptions; readonly cssPath: string; readonly extras: PageExtras }
> {
  const { files, signal } = state;
  const { analytics, resources, caches, preview, minify } = options;
  // The back-to-top button (F-CM-9) on the pages that show it, its classes compiled with theirs.
  const siteText = siteTextOf(site);
  const backToTop = backToTopHtml(siteText);
  // One single-picture lightbox on each page with an Image that opens larger, which they share
  // (#646), its classes compiled too.
  const lightbox = singleLightboxHtml(siteText);
  const enlarges = (entry: DrawnRegions) =>
    [entry.header, entry.main, entry.footer].some((html) => html.includes(`${ENLARGE_ATTRIBUTE}=`));
  // The consent banner on every page, its classes compiled too (3.8).
  const consent = analytics === undefined ? undefined : consentBannerHtml(analytics, siteText);
  const markup = rendered.flatMap((entry) => [
    entry.header,
    // The page template's own classes: without `flex-1` the Footer isn't at the window's foot.
    `<main class="${mainClass(entry.mainColumn)}">`,
    entry.main,
    entry.footer,
    enlarges(entry) ? lightbox : "",
    showsBackToTop(site, entry.page) ? backToTop : "",
    consent ?? "",
  ]);
  const { page, drawn } = drawnApart(markup.join("\n"));
  stopIfCancelled(signal);
  yield { stage: "styles" };
  const cssOptions: SiteCssOptions = {
    theme: site.theme,
    // The classes in the pages' markup, and the words of the code the person wrote that can be
    // classes: in Custom Code, the page snippets and custom.js (3.9).
    candidates: [
      ...new Set([
        ...classCandidates(`<body class="${BODY_CLASS}">\n${page}`),
        ...siteCodeCandidates(site),
      ]),
    ].sort(),
    // Those of the site's own components go through the check on what each compiles to.
    ...(drawn === undefined ? {} : { ownCandidates: classCandidates(drawn).sort() }),
    fontsUrl: "../fonts/",
    ...(resources.fonts === undefined ? {} : { fonts: resources.fonts }),
    // What the site's own custom.css reads of the theme (6.8): a look moved to CSS needs it.
    keptVariables: cssVariablesUsed(site.code?.css ?? ""),
  };
  const readableCss =
    caches === undefined
      ? await buildSiteCss(resources, cssOptions)
      : await caches.styles.css(cssOptions, preview);
  const css = minify ? minifiedCss(readableCss) : readableCss;
  // A preview's stylesheet keeps one name (3.2), so a change to the styles alone leaves every page
  // as it was and the browser swaps the stylesheet in place; an export's is named by its content.
  const cssPath = preview ? PREVIEW_STYLESHEET : exportStylesheet(contentHash(css));
  files.set(cssPath, text.encode(css));
  return { cssOptions, cssPath, extras: { backToTop, lightbox, consent, enlarges } };
}
