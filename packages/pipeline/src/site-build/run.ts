// The site build (#2637): each stage in its turn, from a snapshot to the site's files.
import { isDeviceName, type SiteSnapshot, siteSnapshotSchema } from "@webforge/model";
import type { ComponentLibrary } from "@webforge/site-components";
import { withBlogPages } from "../blog-pages.js";
import { withAllowedOwn } from "../css.js";
import { pictureImage, withoutWindowWide } from "../images.js";
import { netlifyFormNames } from "../netlify-forms.js";
import type { PipelineResources } from "../resources.js";
import { RUNS_ALL_CODE, RUNS_NO_CODE, withRunnableCode } from "../site-code.js";
import { withThanksPage } from "../thanks-page.js";
import { codeStage } from "./code-stage.js";
import { documentStage } from "./document-stage.js";
import { extrasStage } from "./extras-stage.js";
import { fontStage } from "./font-stage.js";
import { imageStage, windowWideStage } from "./image-stage.js";
import { withoutLeftOut } from "./left-out.js";
import { pageFiles } from "./page-files.js";
import { renderStage } from "./render-stage.js";
import { styleStage } from "./style-stage.js";
import {
  BuildError,
  type BuildEvent,
  type BuildOptions,
  type BuildRun,
  type BuildState,
  type BuiltSite,
} from "./types.js";
import { collectUsed } from "./used.js";

/**
 * Builds a self-contained static site from a snapshot (export pipeline stages 2–9): flat
 * `page.html` files with relative links (X1), readable CSS compiled from the classes used,
 * `webforge.js` only if needed, fonts, and responsive WebP + JPEG/PNG images (X2).
 *
 * Images and documents the snapshot names by hash are read through `resources.readMedia`, one at a
 * time; with `resources.imageCache`, an image encoded before isn't encoded again (R15). `options`
 * can cancel the build and follow its progress. `createPipeline` builds the same way, keeping what
 * it can between builds (3.1).
 */
export async function buildSite(
  snapshot: SiteSnapshot,
  library: ComponentLibrary,
  resources: PipelineResources,
  options: BuildOptions = {},
): Promise<BuiltSite> {
  const events = buildEvents(snapshot, library, resources, {
    mode: "export",
    signal: options.signal,
    output: options.output,
    year: options.year,
    runsCode: options.runsCode,
    host: options.host,
  });
  for (;;) {
    const next = await events.next();
    if (next.done === true) return next.value;
    options.onProgress?.(next.value);
  }
}

/**
 * The build of {@link buildSite}, as the events it goes through, finishing with the site. With
 * `run.caches`, a page or stylesheet unchanged since the last build is taken from them.
 */
export async function* buildEvents(
  snapshot: SiteSnapshot,
  library: ComponentLibrary,
  resources: PipelineResources,
  run: BuildRun,
): AsyncGenerator<BuildEvent, BuiltSite> {
  const { signal, caches } = run;
  const minify = run.output?.minify === true;
  const parsed = siteSnapshotSchema.safeParse(snapshot);
  if (!parsed.success) {
    throw new BuildError("invalid-site", parsed.error.message);
  }
  const preview = run.mode === "preview";
  const picture = run.pictureOnly;
  if (picture !== undefined && !preview) {
    throw new BuildError("invalid-site", "Only a preview builds a picture's page alone");
  }
  // The site's own code that may run (#649, S1 and S6): a preview runs none of it unless its caller
  // says, as the editor doesn't, so a site file can't run a script in the person's browser unasked.
  const runsCode = run.runsCode ?? (preview ? RUNS_NO_CODE : RUNS_ALL_CODE);
  // Without what it can't draw, before anything reads the site (#2791).
  const { site: drawable, warningsOf } = withoutLeftOut(parsed.data, library);
  // The thank-you page a form service sends visitors to (3.7), made if the site has none.
  const onNetlify = run.host === "netlify";
  // And the Blog's own pages, its list and each tag's (6.10b), written from its published posts.
  const { site, thanksPage } = withThanksPage(
    withBlogPages(withRunnableCode(drawable, runsCode), library),
    library,
    onNetlify,
  );
  // Each form's own name in Netlify Forms, for a build for Netlify (4.2).
  const netlifyForms = onNetlify ? netlifyFormNames(site) : undefined;
  // A page whose file Windows won't write (`con.html`, a folder `aux/`) stops the build before
  // anything else, naming the page, so the person can rename it (R16).
  const unwritable = site.pages.find((page) => page.path.split("/").some(isDeviceName));
  if (unwritable !== undefined) {
    throw new BuildError("reserved-name", "A page's name is one Windows keeps for a device", {
      page: unwritable.title,
    });
  }
  const state: BuildState = {
    files: new Map<string, Uint8Array>(),
    warnings: [],
    signal,
  };
  const { files, warnings } = state;

  // Google Analytics and its consent banner (3.8, B4), never in a preview: it would count the
  // person's own visits.
  const analytics = preview ? undefined : site.analytics;
  // A picture's build (#2129): the one page drawn, and what it uses.
  const pages =
    picture === undefined ? site.pages : site.pages.filter((page) => page.path === picture.page);
  // A page the site doesn't have (a draft, left out): no picture, rather than one of nothing.
  if (pages.length === 0) {
    throw new BuildError("invalid-site", "The page to picture isn't one the site has");
  }
  const { behaviours, mediaIds, documentIds } = collectUsed(
    { ...site, pages },
    library,
    analytics,
    picture !== undefined,
  );
  // A picture's images as Media keeps them, and no favicon or share picture, which it doesn't show.
  const made = yield* imageStage(
    state,
    picture === undefined ? site : { ...site, icon: undefined, pages: [] },
    mediaIds,
    resources,
    picture === undefined
      ? undefined
      : (item, original) => pictureImage(item, original, resources.codecs),
  );
  const { missing, icons, shareImages } = made;
  // The one place that says whether a build has the file for across the window (#2812). A preview
  // doesn't: each takes seconds to make, for a screen of more than 1920 px. Its pages, drawn with
  // images that have none, can't offer one, so `windowWideStage` finds none to make.
  const images = preview ? withoutWindowWide(made.images) : made.images;
  const documentPaths = await documentStage(state, site, documentIds, resources);
  const {
    script,
    scriptPath,
    vendorFiles,
    bundled,
    customCss,
    customCssPath,
    customJs,
    customJsPath,
  } = await codeStage(state, site, behaviours, minify, resources);

  // The page cache of this kind of build, which this build's pages replace once it's done.
  // Not a picture's, which renders one page: the preview's pages would go from it.
  const pageCache =
    picture === undefined ? caches?.pages[preview ? "preview" : "export"] : undefined;
  // Render every page, then compile one stylesheet from all the classes they use.
  const { rendered, keptPages } = yield* renderStage(state, site, library, {
    files: {
      images,
      missing,
      documentPaths,
      bundled,
      thanksPage,
      cookieSettings: analytics?.consentBanner === true,
      netlifyForms,
    },
    pageCache,
    preview,
    pages,
    warningsOf,
  });
  // The pictures the pages show across the window in one more width (#2812), but in a preview.
  yield* windowWideStage(state, site, rendered, images, resources);
  const { cssOptions, cssPath, extras } = yield* styleStage(state, site, rendered, {
    analytics,
    resources,
    caches,
    preview,
    minify,
  });
  const year = run.year ?? new Date().getFullYear();
  await pageFiles(state, site, library, rendered, {
    cssPath,
    customCssPath,
    scriptPath,
    customJsPath,
    bundled,
    icons,
    shareImages,
    images,
    extras,
    minify,
    year,
  });
  const withDeveloperFiles = run.output?.developerFiles === true;
  const htaccess = extrasStage(state, site, rendered, {
    icons,
    cssOptions: withDeveloperFiles ? await withAllowedOwn(resources, cssOptions) : cssOptions,
    cssPath,
    script,
    scriptPath,
    vendorFiles,
    customCss,
    customCssPath,
    customJs,
    customJsPath,
    preview,
    withDeveloperFiles,
    year,
  });
  yield* fontStage(state, site, resources, caches, [
    ...cssOptions.candidates,
    ...(cssOptions.ownCandidates ?? []),
  ]);

  // This build's pages replace the last one's, so the cache holds no page that's gone.
  if (pageCache !== undefined) {
    pageCache.clear();
    for (const [key, regions] of keptPages) pageCache.set(key, regions);
  }
  const sorted = new Map([...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  let bytes = 0;
  for (const data of sorted.values()) bytes += data.length;
  return {
    files: sorted,
    titles: new Map(site.pages.map(({ path, title }) => [path, title])),
    shareImages,
    icons,
    ...(htaccess === undefined ? {} : { htaccess }),
    report: { pages: site.pages.length, files: sorted.size, bytes, warnings },
  };
}
