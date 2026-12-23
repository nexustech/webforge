import type { SiteSnapshot } from "@webforge/model";
import type { ComponentLibrary } from "@webforge/site-components";
import { createStyleCompiler } from "./css.js";
import { createMemoryImageCache } from "./memory-image-cache.js";
import type { PipelineResources } from "./resources.js";
import { buildEvents } from "./site-build/run.js";
import type {
  BuildCaches,
  BuildEvent,
  BuildMode,
  BuiltSite,
  OutputOptions,
  PictureOnly,
} from "./site-build/types.js";
import type { RunsCode } from "./site-code.js";

/** What a pipeline's build goes through: the stages of {@link BuildEvent}, then the site. */
export type PipelineEvent = BuildEvent | { readonly stage: "done"; readonly site: BuiltSite };

/** How one build of a {@link Pipeline} runs. */
type PipelineBuildOptions = {
  readonly mode: BuildMode;
  /** Stops the build before its next image or page; it then throws a `cancelled` `BuildError`. */
  readonly signal?: AbortSignal | undefined;
  /** What the export writes besides the site: minified files, developer files. */
  readonly output?: OutputOptions | undefined;
  /** The year `{year}` stands for (F-CM-8): this year when left out. */
  readonly year?: number | undefined;
  /** Which of the site's own code goes in (#649): none in a preview and all otherwise, when left out. */
  readonly runsCode?: RunsCode | undefined;
  /**
   * The host a publish is for (4.2): `netlify` draws Netlify Forms for Netlify to find (the render
   * context's `onNetlify`). Any other build leaves them unable to send.
   */
  readonly host?: "netlify" | undefined;
  /** A preview's build for a picture of one page only (#2129): see `PictureOnly`. */
  readonly pictureOnly?: PictureOnly | undefined;
};

/** Builds one open site, as often as asked, keeping between builds what it can (3.1). */
export type Pipeline = {
  /**
   * Builds `snapshot` (architecture §6) with `library`, the site's components, as the events it
   * goes through, the last carrying the site. It throws as `buildSite` does. Tailwind's
   * stylesheets and plugins in `resources` must be the same for every build. The list may differ
   * from one build to the next (#2158): a page drawn with another is never taken from the cache.
   */
  build(
    snapshot: SiteSnapshot,
    library: ComponentLibrary,
    resources: PipelineResources,
    options: PipelineBuildOptions,
  ): AsyncIterable<PipelineEvent>;
};

/** Options of {@link createPipeline}. */
export type PipelineOptions = {
  /** At most this many bytes of encoded images are kept for the next build: 256 MB by default. */
  readonly imageCacheBytes?: number;
};

const IMAGE_CACHE_BYTES = 256 * 1024 * 1024;

/**
 * A pipeline for one open site (3.1). Between builds it keeps, in memory only (R15):
 * - each image it encoded, so a re-export reads and encodes only new or changed images;
 * - each page's HTML, under a hash of everything its render reads, a preview's and an export's apart;
 * - its Tailwind compilers, a preview's and an export's, and the classes each has seen.
 *
 * An export's files are always those `buildSite` would write; only a preview's stylesheet may keep
 * classes a page no longer uses. Drop the pipeline when the site closes, and its caches go with it.
 */
export function createPipeline(options: PipelineOptions = {}): Pipeline {
  const images = createMemoryImageCache(options.imageCacheBytes ?? IMAGE_CACHE_BYTES);
  let caches: BuildCaches | undefined;
  return {
    async *build(
      snapshot,
      library,
      resources,
      { mode, signal, output, year, runsCode, host, pictureOnly },
    ) {
      caches ??= {
        styles: createStyleCompiler(resources),
        pages: { preview: new Map(), export: new Map() },
        fonts: new Map(),
      };
      const site = yield* buildEvents(
        snapshot,
        library,
        { ...resources, imageCache: resources.imageCache ?? images },
        { mode, signal, output, caches, year, runsCode, host, pictureOnly },
      );
      yield { stage: "done", site };
    },
  };
}
