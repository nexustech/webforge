import type { OwnDrawingsByKey, ThemeTokens } from "@webforge/model";
import { createDrawingsCheck, createPipeline } from "@webforge/pipeline";
import type { ComponentLibrary } from "@webforge/site-components";
import { componentsToBuild } from "../shared/component-list.js";
import type { ExportWorkerJobType } from "../shared/export-worker-protocol.js";
import { loadBundledResources, loadStyleResources } from "./bundled-resources.js";
import { checkTried } from "./check-tried.js";
import { createClassCatalogues } from "./class-catalogue.js";
import { createCompileCss } from "./compile-css.js";
import { installWorkerCrashHandlers } from "./crash-handlers.js";
import { itemHtmlFor } from "./item-html.js";
import { createJobDispatch } from "./job-dispatch.js";
import { thumbnailFor } from "./make-thumbnail.js";
import { runPageSizes } from "./page-sizes.js";
import { runExport } from "./run-export.js";
import { createPreviewBuilds } from "./run-preview.js";
import { runPublish } from "./run-publish.js";

// Entry of the export utility process (pipeline "where the work runs", 07). An export runs in a
// process of its own; the canvas keeps one process for compiling its CSS (1.12), Media one for its
// thumbnails (1.16), and the preview server one for its builds (3.2). Wiring only: job-dispatch.ts
// routes each job, run-export.ts, compile-css.ts and make-thumbnail.ts hold the logic, and E2E
// tests cover this file.

// An error nothing caught ends the worker, with a crash report of its frames (R3).
installWorkerCrashHandlers(
  process,
  (crash) => process.parentPort.postMessage(crash),
  () => process.exit(1),
);

// The canvas styles worker's class catalogue (#276), kept per theme for the next jobs.
const classes = createClassCatalogues(loadStyleResources);
// ...and its CSS, from a Tailwind compiler kept for the next jobs (#945).
const compileCss = createCompileCss(loadStyleResources);

// An export asks the main process for each stored image and document as the build reaches it
// (R15), tells it how far it has come, and stops when the main process cancels it. The worker
// lives while the site is open, its pipeline keeping the images it encoded, the pages it rendered
// and its Tailwind compiler in memory for the next export, and never on disk (R13d, 3.1).
// Each job's site is built with its own list of components (#2158): Webforge's with the site's own
// (C1), from the job's snapshot by `componentsToBuild` as the job starts, once what they drew has
// been checked (#2163).
const pipeline = createPipeline();
const checkDrawings = createDrawingsCheck();
const libraryFor = async (
  site: Parameters<typeof componentsToBuild>[0] & { readonly theme: ThemeTokens },
  drawings: OwnDrawingsByKey | undefined,
): Promise<ComponentLibrary> =>
  componentsToBuild({
    ...site,
    drawings:
      drawings === undefined
        ? undefined
        : await checkDrawings(drawings, site.theme, loadStyleResources()),
  });
// The preview server's builds (3.2), each answering with what changed since the last.
const preview = createPreviewBuilds(loadBundledResources, { pipeline });

// Each job by its kind, with what it reads, its cancel and its progress its own (A14).
const dispatch = createJobDispatch<ExportWorkerJobType>(
  {
    export: async (job, { readMedia, signal, onProgress, movedOn }) =>
      runExport(job, loadBundledResources, {
        readMedia,
        signal,
        pipeline,
        library: await libraryFor(job.snapshot, job.snapshot.drawings),
        onProgress,
        movedOn,
      }),
    // Site Check's Check Page Sizes (#2286): built here, where an export keeps its pictures.
    "page-sizes": async (job, { readMedia, signal, onProgress }) =>
      runPageSizes(job, loadBundledResources, {
        readMedia,
        signal,
        pipeline,
        library: await libraryFor(job.snapshot, job.snapshot.drawings),
        onProgress,
      }),
    preview: async (job, { readMedia, onProgress }) =>
      preview(job, {
        readMedia,
        library: await libraryFor(job.snapshot, job.snapshot.drawings),
        onProgress,
      }),
    // A publish (4.5, ADR 0018 §1): built here, where an export is, and sent from here.
    publish: async (job, { readMedia, signal, onProgress, movedOn, onPoint }) =>
      runPublish(job, loadBundledResources, {
        readMedia,
        signal,
        pipeline,
        library: await libraryFor(job.site, job.drawings),
        onProgress,
        movedOn,
        onPoint,
      }),
    // Before a publish, for its gate: the publish's own check then finds every class known.
    "check-drawings": async ({ drawings, theme }) => ({
      type: "drawings-checked",
      drawings: await checkDrawings(drawings, theme, loadStyleResources()),
    }),
    // A component's check (C8, #2166): in the canvas styles worker, which has the styles loaded.
    "check-tried": (job) => checkTried(job, checkDrawings, loadStyleResources()),
    thumbnail: (job) => thumbnailFor(job, loadBundledResources),
    "class-catalogue": (job) => classes.catalogue(job),
    "class-css": (job) => classes.css(job),
    "item-html": async (job) => {
      // Its snapshot has none of the Media, as no picture is read: the sizes name each one.
      const media = Object.keys(job.sizes).map((id) => ({ id }));
      const library = await libraryFor({ ...job.snapshot, media }, job.snapshot.drawings);
      return itemHtmlFor(job, library);
    },
    "compile-css": compileCss,
  },
  (message) => process.parentPort.postMessage(message),
);

process.parentPort.on("message", (event) => {
  dispatch(event.data);
});
