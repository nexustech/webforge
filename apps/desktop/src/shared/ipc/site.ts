import {
  bundledFileSchema,
  COMPONENT_SOURCE_MAX,
  cropSchema,
  exportChoicesSchema,
  FILE_MIME_TYPES,
  fileNameSchema,
  focalPointSchema,
  IMAGE_MIME_TYPES,
  mediaNameSchema,
  sha256HexSchema,
  siteSnapshotSchema,
  siteWeightsSchema,
} from "@webforge/model";
import { z } from "zod";
import { STALE_REASONS, sessionIdSchema } from "./project.js";

/**
 * An image the export needs, named by its hash: the main process reads its bytes from the open
 * site's file, so up to 50 MB per image never travels from the renderer (1.16).
 */
const exportMediaSchema = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9_-]+$/),
  name: mediaNameSchema,
  /** Its name in Media, for main to name it in a preview it stopped (#2859): never logged. */
  fileName: fileNameSchema.optional(),
  mimeType: z.enum(IMAGE_MIME_TYPES),
  hash: sha256HexSchema,
  alt: z.string(),
  focal: focalPointSchema.optional(),
  crop: cropSchema.optional(),
});

/** A document pages link to (1.28), named by its hash like images; copied to `files/` unchanged. */
const exportDocumentSchema = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9_-]+$/),
  name: mediaNameSchema,
  mimeType: z.enum(FILE_MIME_TYPES),
  hash: sha256HexSchema,
});

import type { ExportChoices } from "@webforge/model";
import type { DomainApi } from "../ipc-api.js";
import type { IpcEvent } from "../ipc-event.js";
import { NAMED_BUILD_FAILURES, whatToFixSchema } from "../what-to-fix.js";

export type { ExportChoices };

/**
 * What the renderer sends to export the site: its snapshot, the Media images and documents it may
 * use, the person's choices to remember with the site, and what this export writes. The two differ
 * where an option isn't offered: Simple mode never writes developer files, but keeps the choice
 * Advanced mode made (3.3).
 */
const exportRequestSchema = z.strictObject({
  /** The site, without image or document bytes (the main process fills them in). */
  snapshot: siteSnapshotSchema,
  media: z.array(exportMediaSchema).max(10_000),
  documents: z.array(exportDocumentSchema).max(10_000).optional(),
  /**
   * The source of each of the site's own components a shown element uses, by its id (C5, #2163):
   * what main has drawn for the build, if it's trusted here. It never goes to the worker.
   */
  sources: z.record(z.string(), z.string().max(COMPONENT_SOURCE_MAX)).optional(),
  choices: exportChoicesSchema,
  /** *Minify output* and *Include developer files*, as this export applies them. */
  output: z.strictObject({ minify: z.boolean(), developerFiles: z.boolean() }),
  /** The site's last choices couldn't be read: `choices` don't take their place (#3138). */
  forget: z.literal(true).exactOptional(),
});

/** What the renderer sends to export the site. */
export type ExportRequest = z.infer<typeof exportRequestSchema>;

/**
 * The site as a build takes it from the renderer: its snapshot, and the images and documents it
 * may use by hash. The preview (3.2) sends this; an export adds the person's choices.
 */
export const siteContentSchema = exportRequestSchema.pick({
  snapshot: true,
  media: true,
  documents: true,
  sources: true,
});

/** The site as a build takes it from the renderer. */
export type SiteContent = z.infer<typeof siteContentSchema>;

/** Why an export failed; the renderer shows a translated message for each. */
export const EXPORT_FAILURES = [
  "folder-not-empty",
  "build-failed",
  "write-failed",
  // One of the site's own components couldn't be drawn just then, for no fault of its own (C5).
  "not-drawn",
  // Too large for a ZIP file (3.3): a folder takes it.
  "too-large",
  ...NAMED_BUILD_FAILURES,
] as const;

const exportFailureReasonSchema = z.enum(EXPORT_FAILURES);

/** One of {@link EXPORT_FAILURES}. */
export type ExportFailure = (typeof EXPORT_FAILURES)[number];

/**
 * A problem the export found that didn't stop it (X5), for the export report: a link to a page or
 * file that isn't there, or an image deleted from Media. `page` is the page's path ("" for the
 * whole site); `detail` what the link pointed at, or the image's id. `not-minified`: *Minify
 * output* left the page readable. `missing-icon`, `small-icon`: the site icon gave no favicon.
 * `missing-logo`: the logo was deleted from Media, so the Header shows the site's name (HF-1).
 * `missing-logo-on-dark`: the logo for dark backgrounds was, so the Header shows the logo (HH-2).
 * `custom-script`: the site's `custom.js` has a mistake; `detail` is its line (3.9).
 * `item-left-out`: a section or element of a component the site's list lacks wasn't drawn (#2158).
 * `item-untrusted`, `item-nothing-shown`, `item-faulty`, `item-newer`: one of the site's own
 * components wasn't (C5), as its code isn't confirmed here, it shows nothing with its values, its
 * code is at fault (`item-loose-*` names the fault), or it needs a newer Webforge; `detail` is its
 * name.
 * `place`: the Header or Footer it's in, said once for the pages that show it, `page` then "" (#2791).
 */
const exportWarningSchema = z.strictObject({
  code: z.enum([
    "broken-link",
    "missing-image",
    "not-minified",
    "missing-icon",
    "missing-logo",
    "missing-logo-on-dark",
    "small-icon",
    "form-unset",
    "custom-script",
    "missing-kept-file",
    "item-left-out",
    "item-untrusted",
    "item-nothing-shown",
    "item-faulty",
    "item-loose-list-item",
    "item-loose-table-part",
    "item-loose-in-table",
    "item-too-many-classes",
    "item-unknown-behaviour",
    "item-misplaced-part",
    "item-newer",
  ]),
  page: z.string().max(1024),
  detail: z.string().max(2048),
  place: z.enum(["header", "footer"]).optional(),
});

/**
 * One long-running operation the renderer starts (A14): an export, or adding files chosen in
 * Media's dialog (#2748). The renderer names it as it starts it, its progress comes back under that
 * name, and a cancel names it, so cancelling one operation stops no other.
 */
export const operationIdSchema = z.uuid();

/** At most this many warnings reach the report; it says how many more there were. */
export const MAX_REPORTED_WARNINGS = 500;

/** A build's warnings as a report has them: the first {@link MAX_REPORTED_WARNINGS}, and how many. */
export const reportedWarningsSchema = z.strictObject({
  warnings: z.array(exportWarningSchema).max(MAX_REPORTED_WARNINGS),
  /** How many warnings there were, those left out of `warnings` included. */
  warningCount: z.int().nonnegative(),
});

/** See {@link reportedWarningsSchema}. */
export type ReportedWarnings = z.infer<typeof reportedWarningsSchema>;

/** Why a build that writes nothing failed (#2286): the export's reasons that aren't about where. */
export const PAGE_SIZES_FAILURES = ["build-failed", "not-drawn", ...NAMED_BUILD_FAILURES] as const;

/** Outcome of exporting the site to a folder or a ZIP. */
const exportResultSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("exported"),
    format: z.enum(["folder", "zip"]),
    /** The chosen folder's or ZIP file's name. */
    name: z.string().min(1),
    /**
     * Its full path, for the report to show (#1171). Shown only: the renderer never sends a path,
     * and *Show the Folder* asks main to show what it wrote itself (architecture §File paths).
     */
    location: z.string().min(1),
    pages: z.int().nonnegative(),
    files: z.int().nonnegative(),
    /** The site's size, before a ZIP compresses it. */
    bytes: z.int().nonnegative(),
    ...reportedWarningsSchema.shape,
    /** What a phone downloads for each page (#2286), where it could be worked out. */
    sizes: siteWeightsSchema.optional(),
  }),
  z.strictObject({ status: z.literal("canceled") }),
  z.strictObject({
    status: z.literal("failed"),
    reason: exportFailureReasonSchema,
    ...whatToFixSchema.shape,
  }),
]);

/** Outcome of exporting the site to a folder or a ZIP. */
export type ExportResult = z.infer<typeof exportResultSchema>;

/** What came of *Check Page Sizes* (#2286). */
const pageSizesResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("measured"), sizes: siteWeightsSchema }),
  z.strictObject({ status: z.literal("canceled") }),
  z.strictObject({
    status: z.literal("failed"),
    reason: z.enum(PAGE_SIZES_FAILURES),
    ...whatToFixSchema.shape,
  }),
]);

/** What came of *Check Page Sizes*. */
export type PageSizesResult = z.infer<typeof pageSizesResultSchema>;

/**
 * How far a build of the site has come (3.1), whatever it's for: the stage it has started, and for
 * images and pages which one (from 0) of how many.
 */
export const buildProgressSchema = z.discriminatedUnion("stage", [
  z.strictObject({
    // `components`: the site's own, drawn before the build starts (C5, #2163).
    stage: z.enum(["components", "images", "pages"]),
    done: z.int().nonnegative(),
    total: z.int().nonnegative(),
  }),
  z.strictObject({ stage: z.enum(["styles", "fonts"]) }),
]);

/** How far a build of the site has come. */
export type BuildProgress = z.infer<typeof buildProgressSchema>;

/** How far an export has come (3.1): its build, then the folder or ZIP being written (`writing`). */
export const exportProgressSchema = z.discriminatedUnion("stage", [
  buildProgressSchema,
  z.strictObject({ stage: z.literal("writing") }),
]);

/** How far an export has come. */
export type ExportProgress = z.infer<typeof exportProgressSchema>;

/** The most files a stylesheet kept with the site may name, downloaded with it (3.9). */
export const BUNDLE_MAX_NESTED = 30;

/**
 * What came of Download and bundle (C8, 3.9): the files to keep with the site, the asked-for one
 * first and then those it names if it's a stylesheet, their bytes stored in the site file; or why
 * not. See `DownloadFailure` in main's bundle-download.ts; the rest are the site's own reasons.
 */
const bundleResultSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("bundled"),
    files: z
      .array(bundledFileSchema)
      .min(1)
      .max(BUNDLE_MAX_NESTED + 1),
  }),
  z.strictObject({
    status: z.literal("failed"),
    reason: z.enum([
      "not-https",
      "local",
      "offline",
      "not-found",
      "too-large",
      "not-a-file",
      ...STALE_REASONS,
      "read-only",
      "unknown",
    ]),
  }),
]);

/** What came of Download and bundle. */
export type BundleResult = z.infer<typeof bundleResultSchema>;

/**
 * IPC channels of the `site` domain (`site:*`). Each call that reads or changes the open site
 * names the opening it is for (`sessionId`, R6, #663): main refuses one whose site has gone.
 */
export const siteChannels = {
  /**
   * Asks for a folder (open dialog in main), builds the site in a utility process and writes it
   * there (export pipeline, 07), as operation `operationId`, which its progress and its cancel
   * name. An id already under way is refused (`canceled`).
   */
  export: {
    channel: "site:export",
    request: z.tuple([sessionIdSchema, exportRequestSchema, operationIdSchema]),
    response: exportResultSchema,
  },
  /**
   * *Check Page Sizes* (#2286): builds the site as an export does, writing nothing, and answers what
   * a phone downloads for each page. An operation as an export is, with an export's progress; its
   * cancel is `cancelExport`.
   */
  pageSizes: {
    channel: "site:page-sizes",
    request: z.tuple([sessionIdSchema, siteContentSchema, operationIdSchema]),
    response: pageSizesResultSchema,
  },
  /** What the person chose for the open site's last export: the defaults until there was one. */
  exportChoices: {
    channel: "site:export-choices",
    request: z.tuple([sessionIdSchema]),
    response: exportChoicesSchema,
  },
  /**
   * Remembers the person's export choices with the open site at once (3.3): *Don't ask again for
   * this site* holds even if the export that follows is cancelled.
   */
  setExportChoices: {
    channel: "site:set-export-choices",
    request: z.tuple([sessionIdSchema, exportChoicesSchema]),
    response: z.null(),
  },
  /**
   * *Preview from disk* (07): opens the open site's last export, its home page in the default
   * browser or its ZIP file in the file manager. `none` when this site hasn't been exported since
   * it opened; `missing` when the export was moved or deleted since.
   */
  openExport: {
    channel: "site:open-export",
    request: z.tuple([sessionIdSchema]),
    response: z.enum(["opened", "none", "missing"]),
  },
  /**
   * *Show the Folder* (#1171): shows the open site's last export in the file manager, a folder
   * opened, a ZIP file in its folder. `none` and `missing` as for `openExport`.
   */
  showExport: {
    channel: "site:show-export",
    request: z.tuple([sessionIdSchema]),
    response: z.enum(["opened", "none", "missing"]),
  },
  /**
   * Cancels export `operationId`, or that check of page sizes, if it is under way (3.1): it stops
   * before its next image or page and answers `canceled`, changing nothing on disk. No other export
   * or operation stops.
   */
  cancelExport: {
    channel: "site:cancel-export",
    request: z.tuple([operationIdSchema]),
    response: z.null(),
  },
  /**
   * Download and bundle (C8, 3.9): downloads the file at an address the site's code names, on the
   * person's click only, and stores it in the open site's file, if it is still the opening
   * `sessionId` names. The renderer then keeps it in the site's code, as one undo step.
   */
  bundleFile: {
    channel: "site:bundle-file",
    request: z.tuple([sessionIdSchema, z.string().max(2048)]),
    response: bundleResultSchema,
  },
} as const;

/** Messages the main process sends to the renderer in the `site` domain. */
export const siteEvents = {
  /** How far export `operationId`, or that check of page sizes, has come. */
  exportProgress: {
    channel: "site:export-progress",
    args: z.tuple([operationIdSchema, exportProgressSchema]),
  },
} as const satisfies Record<string, IpcEvent>;

/** `window.webforge.site`. One method for each of its calls (#1987). */
export type SiteApi = DomainApi<
  typeof siteChannels,
  {
    /** Calls `listener` with each export's progress, by its operation. Returns a stop function. */
    readonly onExportProgress: (
      listener: (operationId: string, progress: ExportProgress) => void,
    ) => () => void;
  }
>;
