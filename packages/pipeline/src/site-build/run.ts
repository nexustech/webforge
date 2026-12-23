import { createHash } from "node:crypto";
import { WebforgeError } from "@webforge/errors";
import {
  type BundledFile,
  collectionPictures,
  cssVariablesUsed,
  DOCUMENT_EXTENSIONS,
  isDeviceName,
  itemPicturesShown,
  type MediaItem,
  type NodeDoc,
  type SitePage,
  type SiteSnapshot,
  siteSnapshotSchema,
} from "@webforge/model";
import {
  BEHAVIOUR_SCRIPTS,
  backToTopHtml,
  behavioursUsedBy,
  type ComponentLibrary,
  consentBannerHtml,
  documentsLinkedBy,
  ENLARGE_ATTRIBUTE,
  highlightsSectionInView,
  mediaUsedBy,
  postPicturesShownBy,
  type RenderedPage,
  type ResolvedImage,
  renderPage,
  singleLightboxHtml,
  themeMoves,
  UnknownComponentError,
} from "@webforge/site-components";
import { fontFacesFor, usesAccentFont } from "@webforge/themes";
import { feedFiles, feedLinks, withBlogPages } from "../blog-pages.js";
import { buildSiteCss, classCandidates, type SiteCssOptions, type StyleCompiler } from "../css.js";
import { developerFiles } from "../developer-files.js";
import {
  type BuildWarning,
  type PageRenderFiles,
  pagePrefix,
  pageRender,
  postsOf,
  type RenderSite,
  renderSiteOf,
} from "../export-context.js";
import { BODY_CLASS, iconLinks, pageDocument, type SiteIcon } from "../html.js";
import {
  type ImageOriginal,
  pictureImage,
  processImage,
  UndecodableImageError,
} from "../images.js";
import { htmlToMarkdown } from "../markdown.js";
import { minifiedCss, minifiedHtml, minifiedJs } from "../minify.js";
import { netlifyFormNames } from "../netlify-forms.js";
import { PREVIEW_STYLESHEET } from "../preview-stylesheet.js";
import { htaccessRules, redirectFiles, writtenRedirects } from "../redirects.js";
import type { PipelineResources } from "../resources.js";
import { scriptMistake } from "../script-mistake.js";
import {
  RUNS_ALL_CODE,
  RUNS_NO_CODE,
  type RunsCode,
  siteCodeCandidates,
  toBundled,
  withRunnableCode,
} from "../site-code.js";
import {
  hasSitemap,
  llmsTxt,
  markdownPage,
  markdownUrl,
  pageTitle,
  readableByAi,
  readablePages,
  robotsTxt,
  shareTags,
  siteAddress,
  sitemapXml,
  webManifest,
  withYear,
} from "../site-files.js";
import { iconFiles, shareImageFile } from "../site-images.js";
import { siteTextOf } from "../site-text.js";
import { structuredData } from "../structured-data.js";
import { withThanksPage } from "../thanks-page.js";

/**
 * Why a build failed (X5 errors). The app shows a translated message for each code.
 * `missing-font`: a font the theme uses isn't installed as the catalogue lists it (2.2).
 * `cancelled`: the build's signal was aborted (R15).
 * `reserved-name`: a page or its folder is named after a Windows device (`con`, `aux`, `nul`…), so
 * its file can't be written there (R16).
 * `unreadable-image`: a Media image isn't decoded, being larger than 50 megapixels or not the kind
 * of image it is stored as (S12); `image` names it.
 */
export type BuildErrorCode =
  | "invalid-site"
  | "unknown-component"
  | "missing-font"
  | "cancelled"
  | "reserved-name"
  | "unreadable-image";

/** A build that cannot produce a working site. */
export class BuildError extends WebforgeError<BuildErrorCode> {
  override readonly name = "BuildError";
  /** The title of the page the build stopped at, for the message telling the person to fix it. */
  readonly page: string | undefined;
  /** The id of the Media image the build couldn't decode (`unreadable-image`), to replace. */
  readonly image: string | undefined;

  constructor(
    code: BuildErrorCode,
    message: string,
    options?: ErrorOptions & { readonly page?: string; readonly image?: string },
  ) {
    super(code, message, options);
    this.page = options?.page;
    this.image = options?.image;
  }
}

/**
 * What `make` makes from Media image `item`, an original it refuses to decode (S12) failing the
 * build as `unreadable-image`, naming the image for the person to replace.
 */
async function decodingOf<T>(item: MediaItem, make: () => Promise<T>): Promise<T> {
  try {
    return await make();
  } catch (error) {
    if (error instanceof UndecodableImageError) {
      throw new BuildError("unreadable-image", error.message, { image: item.id, cause: error });
    }
    throw error;
  }
}

/** The site's own `custom.css` or `custom.js` as its file holds it, or nothing when it's empty. */
function ownCode(code: string | undefined): string | undefined {
  const trimmed = code?.trim() ?? "";
  return trimmed === ""
    ? undefined
    : `${trimmed}
`;
}

/** The output of a build: every file of the site by relative path, plus a report. */
export type BuiltSite = {
  /** Paths use `/`, e.g. `index.html`, `assets/css/site.3f9a1c2b4d.css`. Sorted. */
  readonly files: ReadonlyMap<string, Uint8Array>;
  /**
   * Each page's share picture (3.4), by page path: the file among `files`, for its `og:image`
   * (3.5). A page with none, or whose image was deleted from Media, isn't in it.
   */
  readonly shareImages: ReadonlyMap<string, string>;
  /** The icon set made from Site Settings' icon (3.4), for the web app manifest (3.5). */
  readonly icons: readonly SiteIcon[];
  /**
   * The rules an Apache host needs for a real 301 at each old address the build wrote a page at
   * (5.15, CC-7): what publishing to a file-transfer destination writes into the host's
   * `.htaccess`, as a marked block, when the destination asks. None in a preview, or without old
   * addresses.
   */
  readonly htaccess?: string | undefined;
  readonly report: {
    readonly pages: number;
    readonly files: number;
    readonly bytes: number;
    readonly warnings: readonly BuildWarning[];
  };
};

/**
 * How far a build has come (R15), for a progress bar: each image and page as it starts, then the
 * stylesheet and the fonts.
 */
export type BuildEvent =
  | { readonly stage: "images" | "pages"; readonly done: number; readonly total: number }
  | { readonly stage: "styles" | "fonts" };

/** The person's choices for what an export writes (3.3). Both are off unless asked for. */
export type OutputOptions = {
  /** *Minify output* (F-EX-3, X4): HTML, CSS and JS as small as is safe, instead of readable. */
  readonly minify?: boolean | undefined;
  /** *Include developer files* (F-EX-4, X6): the stylesheet's source and the theme, in `developer/`. */
  readonly developerFiles?: boolean | undefined;
};

/** How a build is run: a signal that cancels it, what to tell of its progress, what to write. */
export type BuildOptions = {
  /** Stops the build before its next image or page; it then throws a `cancelled` {@link BuildError}. */
  readonly signal?: AbortSignal | undefined;
  readonly onProgress?: ((event: BuildEvent) => void) | undefined;
  readonly output?: OutputOptions | undefined;
  /** The year `{year}` stands for in the site's text (F-CM-8): this year when left out. */
  readonly year?: number | undefined;
  /** Which of the site's own code goes in (#649): all of it when left out. */
  readonly runsCode?: RunsCode | undefined;
  /**
   * The host a publish is for (4.2): `netlify` draws Netlify Forms for Netlify to find (the render
   * context's `onNetlify`). Any other build leaves them unable to send.
   */
  readonly host?: "netlify" | undefined;
};

/**
 * What a build is for (architecture §6). An export and a publish build the same files; a preview
 * (3.2) lets its stylesheet keep classes between builds, so an edit's CSS is ready at once.
 */
export type BuildMode = "preview" | "export" | "publish";

/** A page's rendered regions, with the problems found rendering them. */
type RenderedRegions = RenderedPage & { readonly warnings: readonly BuildWarning[] };

/**
 * What a pipeline keeps between builds (3.1, `createPipeline`): its Tailwind compiler, and each
 * page's HTML under a hash of everything its render reads, so an unchanged page isn't rendered
 * again. Only the last finished build's pages are kept.
 */
export type BuildCaches = {
  readonly styles: StyleCompiler;
  /**
   * Each page's rendered regions, by a hash of what its render reads: a preview's and an export's
   * apart, as their pages' keys never match and each build keeps only its own pages (#671). A
   * publish builds what an export does, so it shares the export's.
   */
  readonly pages: {
    readonly preview: Map<string, RenderedRegions>;
    readonly export: Map<string, RenderedRegions>;
  };
  /** Each font file checked against the catalogue's hash, by name: the same bytes aren't hashed again. */
  readonly fonts: Map<string, Uint8Array>;
};

/**
 * How {@link buildEvents} runs: what for, its cancel signal, its output, the caches it may use and
 * the year `{year}` stands for (this year when left out).
 */
type BuildRun = {
  readonly mode: BuildMode;
  readonly signal?: AbortSignal | undefined;
  readonly output?: OutputOptions | undefined;
  readonly caches?: BuildCaches | undefined;
  readonly year?: number | undefined;
  /** Which of the site's own code goes in (#649): none in a preview and all otherwise, when left out. */
  readonly runsCode?: RunsCode | undefined;
  readonly host?: "netlify" | undefined;
  /** A build for a picture of one page only, in a preview (#2129): see {@link PictureOnly}. */
  readonly pictureOnly?: PictureOnly | undefined;
};

/**
 * A preview's build for a picture of one page (#2129): a site's in the Recent list, a version's
 * (#1561). Only `page` is written, with the Header, Footer and stylesheet it needs; its images go
 * in as Media keeps them, not made into WebP and their sizes (`pictureImage`); no favicon or share
 * picture. Never an export's or a publish's: {@link buildEvents} refuses it there.
 */
export type PictureOnly = { readonly page: string };

const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");

function contentHash(data: string | Uint8Array): string {
  return sha256(data).slice(0, 10);
}

/**
 * The site's files besides its pages (3.5): `robots.txt` always, the web app manifest with the
 * icon set, and the sitemap with a web address, search engines allowed and the sitemap on.
 */
function siteFiles(site: SiteSnapshot, icons: readonly SiteIcon[]): [string, string][] {
  const address = siteAddress(site);
  const files: [string, string][] = [["robots.txt", robotsTxt(site)]];
  if (icons.length > 0) files.push(["site.webmanifest", webManifest(site, icons)]);
  if (hasSitemap(site) && address !== undefined) {
    files.push(["sitemap.xml", sitemapXml(site, address)]);
  }
  // Each Blog's RSS feed, with a web address (6.10b).
  files.push(...feedFiles(site));
  return files;
}

/** Whether `page` has the back-to-top button: Site Settings ask for it, and it doesn't hide it. */
function showsBackToTop(site: SiteSnapshot, page: SitePage): boolean {
  return site.backToTop === true && page.hideBackToTop !== true;
}

/** Throws a `cancelled` {@link BuildError} once `signal` is aborted. */
function stopIfCancelled(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) throw new BuildError("cancelled", "The build was cancelled");
}

/**
 * The original bytes of an image or document: the snapshot's own, or those the site stores under
 * its hash (R15). `mime`, when given, must be the stored type: a document is exported under its
 * type's extension. `undefined` when there are none.
 */
async function bytesOf(
  item: { readonly data?: Uint8Array | undefined; readonly hash?: string | undefined },
  resources: PipelineResources,
  mime?: string,
): Promise<Uint8Array | undefined> {
  if (item.data !== undefined) return item.data;
  if (item.hash === undefined || resources.readMedia === undefined) return undefined;
  const stored = await resources.readMedia(item.hash);
  if (stored === undefined || (mime !== undefined && stored.mime !== mime)) return undefined;
  return stored.data;
}

function allNodes(site: SiteSnapshot): NodeDoc[] {
  return [
    ...site.layout.header,
    ...site.layout.footer,
    ...site.pages.flatMap((page) => page.doc.content),
  ];
}

/** Encodes the text files a build writes. */
const text = new TextEncoder();

/** What each stage of a build writes to, and its cancelling (#1996). */
type BuildState = {
  /** The site's files, by path. */
  readonly files: Map<string, Uint8Array>;
  readonly warnings: BuildWarning[];
  readonly signal: AbortSignal | undefined;
};

/** What a site uses: its behaviours, and the Media and documents it shows or links to. */
function collectUsed(
  site: SiteSnapshot,
  library: ComponentLibrary,
  analytics: SiteSnapshot["analytics"],
  /** A picture's build (#2129): only the posts its page shows, not every post's picture. */
  forPicture: boolean,
) {
  let behaviours: ReturnType<typeof behavioursUsedBy>;
  let mediaIds: Set<string>;
  let documentIds: Set<string>;
  try {
    behaviours = behavioursUsedBy(allNodes(site), library);
    if (site.pages.some((page) => showsBackToTop(site, page))) {
      behaviours = [...behaviours, "back-to-top" as const].sort();
    }
    // The theme's Animations (5.44, MO-1): its sections move in, whether or not one sets its own.
    if (themeMoves(site.theme.animations) && !behaviours.includes("animate")) {
      behaviours = [...behaviours, "animate" as const].sort();
    }
    if (analytics !== undefined) {
      behaviours = [...behaviours, "consent" as const].sort();
    }
    // The section in view, on a page the menu links into, unless the Header turns it off (5.10b).
    if (highlightsSectionInView(site.menu, site.layout.header)) {
      behaviours = [...behaviours, "section-spy" as const].sort();
    }
    mediaIds = mediaUsedBy(allNodes(site), library);
    // The Header's logo from Site Settings (HF-1), as any picture a page shows: WebP and a fallback.
    if (site.logo !== undefined) mediaIds.add(site.logo);
    // And its logo for dark backgrounds (HH-2), which it shows on a dark colour.
    if (site.logoOnDark !== undefined) mediaIds.add(site.logoOnDark);
    // The pictures of posts their Blog's design shows (6.10a).
    for (const id of site.pages.flatMap(itemPicturesShown)) mediaIds.add(id);
    // And every published post's picture, which Latest posts' cards and the Blog's own pages
    // show whether or not its design does (6.10b); for a picture, the posts its page lists.
    const postPictures = forPicture
      ? postPicturesShownBy(allNodes(site), library, postsOf(site.collections ?? []))
      : collectionPictures(site.collections);
    for (const id of postPictures) mediaIds.add(id);
    documentIds = documentsLinkedBy(allNodes(site), library);
    // Documents the navigation menu links to are exported too.
    for (const item of site.menu?.items.flatMap((entry) =>
      entry.kind === "group" ? entry.children : [entry],
    ) ?? []) {
      if ((item.kind === "link" || item.kind === "button") && item.link.kind === "file") {
        documentIds.add(item.link.mediaId);
      }
    }
  } catch (error) {
    if (error instanceof UnknownComponentError) {
      throw new BuildError("unknown-component", error.message);
    }
    throw error;
  }
  return { behaviours, mediaIds, documentIds };
}

/** Makes an image's files and how pages place it; none if its original can't be read. */
type MakeImage = (
  item: MediaItem,
  original: ImageOriginal,
) => Promise<Awaited<ReturnType<typeof processImage>>>;

/** The images a site's pages show, as the image stage made them. */
type ImagesMade = {
  readonly images: Map<string, ResolvedImage>;
  /** The images gone from Media that a page still shows. */
  readonly missing: Set<string>;
  readonly icons: readonly SiteIcon[];
  /** Each page's share picture's path, by the page's path. */
  readonly shareImages: Map<string, string>;
};

/**
 * The images stage (1.16, 3.4): each image a page shows, then the favicon set from Site Settings'
 * icon and each page's share picture, a progress event before each. Images first, as pages need
 * their sizes and file names. An image deleted from Media while a page still places it is left out
 * there, with a warning, rather than failing the export.
 */
async function* imageStage(
  state: BuildState,
  site: SiteSnapshot,
  mediaIds: ReadonlySet<string>,
  resources: PipelineResources,
  /** Makes each image's files: an export's sizes and WebP, or a picture's one file (#2129). */
  makeImage: MakeImage = (item, original) =>
    processImage(item, original, resources.codecs, { cache: resources.imageCache }),
): AsyncGenerator<BuildEvent, ImagesMade> {
  const { files, warnings, signal } = state;
  const images = new Map<string, ResolvedImage>();
  const missing = new Set<string>();
  const imageIds = [...mediaIds].sort();
  // The hash keys the cache, so an image found there is never read.
  const originalOf = (item: MediaItem) => ({
    hash: item.hash ?? sha256(item.data ?? new Uint8Array()),
    read: () => bytesOf(item, resources),
  });
  // The stage counts the favicon set and each share picture too (3.4), made after the images.
  const shareIds = [
    ...new Set(
      site.pages.flatMap((page) => (page.shareImage === undefined ? [] : [page.shareImage])),
    ),
  ];
  const imagesTotal = imageIds.length + (site.icon === undefined ? 0 : 1) + shareIds.length;
  let imagesDone = 0;
  /**
   * One step of the stage: stops if cancelled, tells its progress, then makes `item`'s files with
   * `make` as it decodes; nothing for an item gone from Media.
   */
  async function* step<T>(
    item: MediaItem | undefined,
    make: (item: MediaItem) => Promise<T>,
  ): AsyncGenerator<BuildEvent, T | undefined> {
    stopIfCancelled(signal);
    yield { stage: "images", done: imagesDone++, total: imagesTotal };
    return item === undefined ? undefined : await decodingOf(item, () => make(item));
  }
  const mediaById = new Map(site.media.map((item) => [item.id, item]));
  for (const id of imageIds) {
    const processed = yield* step(
      site.media.find((media) => media.id === id),
      (item) => makeImage(item, originalOf(item)),
    );
    if (processed === undefined) {
      missing.add(id);
      continue;
    }
    for (const file of processed.files) {
      files.set(`assets/img/${file.path}`, file.data);
    }
    images.set(id, processed.image);
  }
  // A logo gone from Media: one warning for the site, as the icon's, not one for every page's Header
  // (`pageRender` leaves it out of each page's).
  if (site.logo !== undefined && missing.has(site.logo)) {
    warnings.push({ code: "missing-logo", page: "", detail: site.logo });
  }
  // The logo for dark backgrounds gone (HH-2): one for the site too, the Header showing the logo.
  if (site.logoOnDark !== undefined && missing.has(site.logoOnDark)) {
    warnings.push({ code: "missing-logo-on-dark", page: "", detail: site.logoOnDark });
  }

  // The favicon set from Site Settings' icon, and each page's share picture (3.4).
  let icons: readonly SiteIcon[] = [];
  if (site.icon !== undefined) {
    const made = yield* step(mediaById.get(site.icon), (icon) =>
      iconFiles(icon, originalOf(icon), resources.codecs, resources.imageCache),
    );
    for (const file of made?.files ?? []) files.set(file.path, file.data);
    icons = made?.icons ?? [];
    // Deleted from Media since, or too small for the smallest icon: the site has no favicon.
    if (made === undefined) {
      warnings.push({ code: "missing-icon", page: "", detail: site.icon });
    } else if (made.files.length === 0) {
      warnings.push({ code: "small-icon", page: "", detail: site.icon });
    }
  }
  const shareFiles = new Map<string, string | undefined>();
  for (const id of shareIds) {
    const made = yield* step(mediaById.get(id), (item) =>
      shareImageFile(item, originalOf(item), resources.codecs, resources.imageCache),
    );
    if (made !== undefined) files.set(made.path, made.data);
    shareFiles.set(id, made?.path);
  }
  const shareImages = new Map<string, string>();
  for (const page of site.pages) {
    if (page.shareImage === undefined) continue;
    const path = shareFiles.get(page.shareImage);
    if (path === undefined) {
      // Deleted from Media since: the page is shared without a picture.
      warnings.push({ code: "missing-image", page: page.path, detail: page.shareImage });
    } else {
      shareImages.set(page.path, path);
    }
  }
  return { images, missing, icons, shareImages };
}

/**
 * The documents pages link to, copied unchanged under their Media name (1.28), with their paths by
 * id. Documents nothing links to aren't exported; a link to one deleted from Media goes nowhere.
 */
async function documentStage(
  state: BuildState,
  site: SiteSnapshot,
  documentIds: ReadonlySet<string>,
  resources: PipelineResources,
): Promise<Map<string, string>> {
  const { files, signal } = state;
  const documentPaths = new Map<string, string>();
  for (const id of [...documentIds].sort()) {
    stopIfCancelled(signal);
    const item = site.documents?.find((document) => document.id === id);
    if (item === undefined) continue;
    const data = await bytesOf(item, resources, item.mimeType);
    if (data === undefined) continue;
    const path = `files/${item.name}.${DOCUMENT_EXTENSIONS[item.mimeType]}`;
    files.set(path, data);
    documentPaths.set(id, path);
  }
  return documentPaths;
}

/**
 * The site's scripts and its own code: webforge.js from the behaviours it uses, the files kept
 * with it, and its custom.css and custom.js. Nothing is written yet, as the pages name them.
 */
async function codeStage(
  state: BuildState,
  site: SiteSnapshot,
  behaviours: readonly (keyof typeof BEHAVIOUR_SCRIPTS)[],
  minify: boolean,
  resources: PipelineResources,
) {
  const { warnings, signal } = state;
  const readableScript =
    behaviours.length === 0
      ? undefined
      : [
          "/* webforge.js: behaviours for this site's components. Classic script, no modules. */",
          // defineComponent checks every behaviour a component names is in behaviours/.
          ...behaviours.flatMap((name) => BEHAVIOUR_SCRIPTS[name]?.trim() ?? []),
          "",
        ].join("\n\n");
  // Minified before it's named, so its name still changes only when it does.
  const script =
    readableScript !== undefined && minify ? await minifiedJs(readableScript) : readableScript;
  const scriptPath =
    script === undefined ? undefined : `assets/js/webforge.${contentHash(script)}.js`;

  // The site's own code (F-ED-15, 3.9): custom.css after the site's stylesheet and custom.js after
  // webforge.js, each a file of its own and as the person wrote it, *Minify output* or not, as
  // Custom Code's scripts and styles are.
  // The files kept with the site (Download and bundle, 3.9), which its code names by address. One
  // whose bytes the site file doesn't have keeps its address, and the report says so.
  const vendorFiles = new Map<string, Uint8Array>();
  const bundled: BundledFile[] = [];
  for (const file of site.code?.bundled ?? []) {
    stopIfCancelled(signal);
    const data = await bytesOf({ hash: file.hash }, resources, file.mime);
    if (data === undefined) {
      warnings.push({ code: "missing-kept-file", page: "", detail: file.file });
      continue;
    }
    bundled.push(file);
    vendorFiles.set(`assets/vendor/${file.file}`, data);
  }
  // custom.css is in assets/css/, two folders from the site's root.
  const customCssText = ownCode(site.code?.css);
  const customCss =
    customCssText === undefined ? undefined : toBundled(bundled, "../../")(customCssText);
  const customCssPath =
    customCss === undefined ? undefined : `assets/css/custom.${contentHash(customCss)}.css`;
  const customJs = ownCode(site.code?.js);
  const customJsPath =
    customJs === undefined ? undefined : `assets/js/custom.${contentHash(customJs)}.js`;
  if (customJs !== undefined) {
    const line = await scriptMistake(customJs);
    if (line !== undefined) warnings.push({ code: "custom-script", page: "", detail: `${line}` });
  }
  return {
    script,
    scriptPath,
    vendorFiles,
    bundled,
    customCss,
    customCssPath,
    customJs,
    customJsPath,
  };
}

/** One page as the render stage drew it, with its path's prefix to the site's root. */
type DrawnPage = RenderedRegions & { readonly page: SitePage; readonly prefix: string };

/**
 * The page cache's key for every page of one build, before each page's own part (#1996): a hash of
 * all a page's render reads but the page, the {@link RenderSite} and the files it's drawn with. A
 * new field of either is in the key by being there; one of the files that isn't written into
 * `keyed` won't compile.
 */
export function renderKeyOf(site: RenderSite, files: PageRenderFiles): string {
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
  return sha256(JSON.stringify({ site, files: keyed }));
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
async function* renderStage(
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
    const { context, regions, warnings: found } = pageRender(renderSite, page, prefix, files);
    // The one static renderer (ADR 0005), whose render functions the canvas draws with too.
    return { ...renderPage(regions, library, context), warnings: found };
  };
  // No page cache (a picture's build, #2129): no keys to work out.
  const sharedKey = pageCache === undefined ? "" : renderKeyOf(renderSite, files);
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

/** What the page documents add to every page, or to some, beyond its regions. */
type PageExtras = {
  readonly backToTop: string;
  readonly lightbox: string;
  readonly consent: string | undefined;
  /** Whether a page has an Image that opens larger, so it needs the lightbox. */
  readonly enlarges: (entry: DrawnRegions) => boolean;
};

/** A page's drawn regions, which {@link PageExtras.enlarges} looks through. */
type DrawnRegions = Pick<RenderedRegions, "header" | "main" | "footer">;

/**
 * The styles stage: one stylesheet compiled from the classes all the pages use, with the page
 * extras' (back to top, lightbox, consent banner), written under its name.
 */
async function* styleStage(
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
    entry.main,
    entry.footer,
    enlarges(entry) ? lightbox : "",
    showsBackToTop(site, entry.page) ? backToTop : "",
    consent ?? "",
  ]);
  stopIfCancelled(signal);
  yield { stage: "styles" };
  const cssOptions: SiteCssOptions = {
    theme: site.theme,
    // The classes in the pages' markup, and the words of the code the person wrote that can be
    // classes: in Custom Code, the page snippets and custom.js (3.9).
    candidates: [
      ...new Set([
        ...classCandidates([`<body class="${BODY_CLASS}">`, ...markup].join("\n")),
        ...siteCodeCandidates(site),
      ]),
    ].sort(),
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
  const cssPath = preview ? PREVIEW_STYLESHEET : `assets/css/site.${contentHash(css)}.css`;
  files.set(cssPath, text.encode(css));
  return { cssOptions, cssPath, extras: { backToTop, lightbox, consent, enlarges } };
}

/** Each page's document: its regions in the page, with its head, scripts and stylesheets. */
async function pageFiles(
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

/**
 * The site's other files: robots.txt, the manifest and the sitemap, the redirects from old
 * addresses, AI tools' copies, developer files, and the scripts and kept files. Gives the
 * `.htaccess` rules for the redirects, if any.
 */
function extrasStage(
  state: BuildState,
  site: SiteSnapshot,
  rendered: readonly DrawnPage[],
  made: {
    readonly icons: readonly SiteIcon[];
    readonly cssOptions: SiteCssOptions;
    readonly cssPath: string;
    readonly script: string | undefined;
    readonly scriptPath: string | undefined;
    readonly vendorFiles: ReadonlyMap<string, Uint8Array>;
    readonly customCss: string | undefined;
    readonly customCssPath: string | undefined;
    readonly customJs: string | undefined;
    readonly customJsPath: string | undefined;
    readonly preview: boolean;
    readonly withDeveloperFiles: boolean;
    readonly year: number;
  },
): string | undefined {
  const { files } = state;
  const { icons, cssOptions, cssPath, script, scriptPath, vendorFiles } = made;
  const { customCss, customCssPath, customJs, customJsPath, preview, withDeveloperFiles, year } =
    made;
  for (const [path, content] of siteFiles(site, icons)) files.set(path, text.encode(content));
  // Old addresses kept working (#862), never in a preview, which no one else reads. A file the
  // export made already (the thank-you page it adds, 3.7) keeps its place, in any case.
  let htaccess: string | undefined;
  if (!preview) {
    const written = writtenRedirects(site, files.keys());
    if (written.length > 0) htaccess = htaccessRules(written);
    for (const [path, content] of redirectFiles(site, files.keys())) {
      files.set(path, text.encode(content));
    }
  }
  // AI tools' copies (F-EX-5), when Site Settings ask for them and don't ask AI companies not to
  // train on the site (6.15); never in a preview, which no one else reads.
  if (readableByAi(site) && !preview) {
    files.set("llms.txt", text.encode(withYear(llmsTxt(site), year)));
    const readable = new Set(readablePages(site));
    for (const entry of rendered) {
      if (!readable.has(entry.page)) continue;
      const content = htmlToMarkdown(entry.main, {
        url: (href) => markdownUrl(site, entry.page.path, href),
      });
      const markdown = withYear(markdownPage(entry.page, content), year);
      files.set(`${entry.page.path}.md`, text.encode(markdown));
    }
  }
  if (withDeveloperFiles) {
    for (const [path, content] of developerFiles(site, cssOptions, cssPath)) {
      files.set(path, text.encode(content));
    }
  }
  if (script !== undefined && scriptPath !== undefined) {
    files.set(scriptPath, text.encode(script));
  }
  // Each file kept with the site, as it was downloaded (3.9).
  for (const [path, data] of vendorFiles) files.set(path, data);
  if (customCss !== undefined && customCssPath !== undefined) {
    files.set(customCssPath, text.encode(customCss));
  }
  if (customJs !== undefined && customJsPath !== undefined) {
    files.set(customJsPath, text.encode(customJs));
  }
  return htaccess;
}

/** The fonts stage: only the fonts the theme uses, each checked against the catalogue. */
async function* fontStage(
  state: BuildState,
  site: SiteSnapshot,
  resources: PipelineResources,
  caches: BuildRun["caches"],
  candidates: readonly string[],
): AsyncGenerator<BuildEvent, void> {
  const { files, signal } = state;
  // Only the fonts the theme uses (2.2), each exactly the file the catalogue (or the download) lists.
  stopIfCancelled(signal);
  yield { stage: "fonts" };
  const accent = usesAccentFont(candidates);
  for (const face of fontFacesFor(site.theme, resources.fonts, { accent })) {
    const data = await resources.readFont(face);
    const checked = caches?.fonts.get(face.file);
    const known =
      checked !== undefined &&
      data !== undefined &&
      Buffer.from(checked.buffer, checked.byteOffset, checked.byteLength).equals(data);
    if (
      !known &&
      (data === undefined || data.byteLength !== face.bytes || sha256(data) !== face.sha256)
    ) {
      throw new BuildError("missing-font", `The font file ${face.file} is missing or damaged`);
    }
    if (data !== undefined) caches?.fonts.set(face.file, data);
    files.set(`assets/fonts/${face.file}`, data);
  }
}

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
  // The thank-you page a form service sends visitors to (3.7), made if the site has none.
  const onNetlify = run.host === "netlify";
  // And the Blog's own pages, its list and each tag's (6.10b), written from its published posts.
  const { site, thanksPage } = withThanksPage(
    withBlogPages(withRunnableCode(parsed.data, runsCode), library),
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
  const { images, missing, icons, shareImages } = yield* imageStage(
    state,
    picture === undefined ? site : { ...site, icon: undefined, pages: [] },
    mediaIds,
    resources,
    picture === undefined
      ? undefined
      : (item, original) => pictureImage(item, original, resources.codecs),
  );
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
  });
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
  const htaccess = extrasStage(state, site, rendered, {
    icons,
    cssOptions,
    cssPath,
    script,
    scriptPath,
    vendorFiles,
    customCss,
    customCssPath,
    customJs,
    customJsPath,
    preview,
    withDeveloperFiles: run.output?.developerFiles === true,
    year,
  });
  yield* fontStage(state, site, resources, caches, cssOptions.candidates);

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
    shareImages,
    icons,
    ...(htaccess === undefined ? {} : { htaccess }),
    report: { pages: site.pages.length, files: sorted.size, bytes, warnings },
  };
}
