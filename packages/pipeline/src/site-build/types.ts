// What the site build's stages share (#2637): its error, its public types, and what each stage
// writes to and hands on. Types a stage's caller or another stage names live here, so no stage
// imports another.
import { WebforgeError } from "@webforge/errors";
import type { SitePage } from "@webforge/model";
import type { RenderedPage } from "@webforge/site-components";
import type { StyleCompiler } from "../css.js";
import type { BuildWarning } from "../export-context.js";
import type { SiteIcon } from "../html.js";
import type { RunsCode } from "../site-code.js";

/**
 * Why a build failed (X5 errors). The app shows a translated message for each code.
 * `missing-font`: a font the theme uses isn't installed as the catalogue lists it (2.2).
 * `cancelled`: the build's signal was aborted (R15).
 * `reserved-name`: a page or its folder is named after a Windows device (`con`, `aux`, `nul`…), so
 * its file can't be written there (R16).
 * `unreadable-image`: a Media image can't be decoded, being larger than 50 megapixels, not the kind
 * of image it is stored as (S12) or damaged (#2851), or its original went while the build ran
 * (#2812); `image` names it.
 * `image-too-tall`: a Media image is over `MAX_EXPORTED_IMAGE_HEIGHT` at the size it's exported
 * (#2851); `image` names it.
 * `print-colours`: a Media image is a CMYK JPEG, stored before Media converted them (#2880); `image`
 * names it.
 */
export type BuildErrorCode =
  | "invalid-site"
  | "missing-font"
  | "cancelled"
  | "reserved-name"
  | "unreadable-image"
  | "image-too-tall"
  | "print-colours";

/** A build that cannot produce a working site. */
export class BuildError extends WebforgeError<BuildErrorCode> {
  override readonly name = "BuildError";
  /** The title of the page the build stopped at, for the message telling the person to fix it. */
  readonly page: string | undefined;
  /** The id of the Media image the build stopped at (`unreadable-image`, `image-too-tall`, `print-colours`). */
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
 * How far a build has come (R15), for a progress bar: each image and page as it starts, each image
 * again that a page shows across the window (#2812), then the stylesheet and the fonts.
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
export type RenderedRegions = RenderedPage & { readonly warnings: readonly BuildWarning[] };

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
export type BuildRun = {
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

/** What each stage of a build writes to, and its cancelling (#1996). */
export type BuildState = {
  /** The site's files, by path. */
  readonly files: Map<string, Uint8Array>;
  readonly warnings: BuildWarning[];
  readonly signal: AbortSignal | undefined;
};

/** One page as the render stage drew it, with its path's prefix to the site's root. */
export type DrawnPage = RenderedRegions & { readonly page: SitePage; readonly prefix: string };

/** What the page documents add to every page, or to some, beyond its regions. */
export type PageExtras = {
  readonly backToTop: string;
  readonly lightbox: string;
  readonly consent: string | undefined;
  /** Whether a page has an Image that opens larger, so it needs the lightbox. */
  readonly enlarges: (entry: DrawnRegions) => boolean;
};

/** A page's drawn regions, which {@link PageExtras.enlarges} looks through. */
export type DrawnRegions = Pick<RenderedRegions, "header" | "main" | "footer">;
