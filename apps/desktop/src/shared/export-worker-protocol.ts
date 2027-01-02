import {
  COMPILED_COMPONENT_MAX,
  COMPONENT_DRAWS_MAX,
  COMPONENT_PLACES_MAX,
  COMPONENT_PROBLEMS_MAX,
  COMPONENT_REFUSALS_MAX,
  COMPONENT_SOURCE_MAX,
  componentDescriptorSchema,
  componentPlaceSchema,
  componentProblemSchema,
  fileTransferSignInSchema,
  fileTransferTrustSchema,
  IMAGE_MIME_TYPES,
  ownDrawingsByKeySchema,
  publishCheckSchema,
  publishDestinationSchema,
  REFUSED_MODULE_NAME_MAX,
  SECRET_MAX,
  sha256HexSchema,
  siteDocSchema,
  siteSnapshotSchema,
  siteWeightsSchema,
  themeSchema,
} from "@webforge/model";
import { PUBLISH_ERROR_CODES, type PublishErrorCode } from "@webforge/publish/codes";
import { catalogueFontSchema, fontFileNameSchema } from "@webforge/themes";
import { z } from "zod";
import { EXPORT_FAILURES, PAGE_SIZES_FAILURES, reportedWarningsSchema } from "./ipc/site.js";
import { refusedPathsSchema } from "./refused-files.js";
import { NAMED_BUILD_FAILURES, whatToFixSchema } from "./what-to-fix.js";

/**
 * The downloaded families a site's theme uses (2.2), as the main process keeps them: its heading
 * and body fonts at most. The worker knows the catalogue's itself.
 */
const downloadedFamiliesSchema = z.array(catalogueFontSchema).max(2);

/**
 * What the main process asks the export worker to do. The snapshot names its images and
 * documents by hash: the worker asks for each one's bytes as the build reaches it (`read-blob`,
 * worker-channel-protocol.ts), so neither process holds them all (R15).
 */
const exportJobSchema = z.strictObject({
  type: z.literal("export"),
  snapshot: siteSnapshotSchema,
  /** Absolute path of the folder or ZIP file to write; chosen by the user in a native dialog. */
  destination: z.string().min(1),
  format: z.enum(["folder", "zip"]),
  /** *Minify output* and *Include developer files* (3.3). */
  output: z.strictObject({ minify: z.boolean(), developerFiles: z.boolean() }),
  /** The site's font files (2.2), read and checked by the main process: the worker reads none. */
  fonts: z
    .array(
      z.strictObject({
        file: fontFileNameSchema,
        data: z.instanceof(Uint8Array),
      }),
    )
    .max(64),
  families: downloadedFamiliesSchema,
});

/** What the main process asks the export worker to do. */
export type ExportJob = z.infer<typeof exportJobSchema>;

/**
 * Builds the open site for the preview server (3.2), in memory: the snapshot, fonts and families
 * as an export's, and nothing written anywhere. The preview worker keeps the files of its last
 * build, to answer with only those that changed.
 */
const previewJobSchema = exportJobSchema
  .omit({ type: true, destination: true, format: true, output: true })
  .extend({
    type: z.literal("preview"),
    /**
     * A build for a picture of this page only (#2129, the pipeline's `PictureOnly`): a version's or
     * a site's picture. Only a preview's job has it, so an export or a publish never builds so.
     */
    pictureOnly: z.strictObject({ page: z.string().min(1) }).optional(),
    /**
     * Tells every step of the build, for a page being saved, whose person is shown them (#2909).
     * Without it the worker only tells that the build is moving, once a second at most.
     */
    everyStep: z.boolean().optional(),
  });

/** Builds the open site for the preview server. */
export type PreviewJob = z.infer<typeof previewJobSchema>;

/**
 * Builds the open site to weigh its pages, for Site Check's *Check Page Sizes* (#2286): as an
 * export's, and nothing written anywhere.
 */
const pageSizesJobSchema = exportJobSchema
  .omit({ type: true, destination: true, format: true, output: true })
  .extend({ type: z.literal("page-sizes") });

/** Builds the open site to weigh its pages. */
export type PageSizesJob = z.infer<typeof pageSizesJobSchema>;

/** A SHA-256, as hex: of a piece of code, or of a stored file. */
const sha256Schema = sha256HexSchema;

/**
 * Publishes a site to a destination (4.5, ADR 0018 §1): the site main read from the file and
 * gated, the destination with the sign-in main read from the keychain for this job only, and what
 * this computer trusts about it. The worker makes the snapshot (§3), builds it and uploads it; it
 * holds the sign-in for the job and never logs it, nor puts it in an outcome.
 */
const publishJobSchema = z.strictObject({
  type: z.literal("publish"),
  site: siteDocSchema,
  /**
   * What the site's own components drew (C5, #2163), by `ownDrawingKey`. Not there while a deploy is
   * to be restored: the worker then asks for them if it has to build the site after all.
   */
  drawings: ownDrawingsByKeySchema.optional(),
  destination: publishDestinationSchema,
  signIn: z.union([
    fileTransferSignInSchema,
    z.strictObject({ token: z.string().min(1).max(SECRET_MAX) }),
  ]),
  trust: fileTransferTrustSchema,
  /** The site and destination the remote manifest records (A8), and leave to replace another. */
  target: z.strictObject({
    site: z.strictObject({
      projectId: z.string().min(1).max(200),
      destinationId: z.string().min(1).max(200),
    }),
    replaceOtherSite: z.boolean().optional(),
  }),
  /**
   * The SHA-256 of each piece of the site's code its owner trusts on this computer (#649): the
   * rest is built blank, as an export leaves it.
   */
  trustedCode: z.array(sha256Schema).max(10_000),
  fonts: exportJobSchema.shape.fonts,
  families: downloadedFamiliesSchema,
  /**
   * Netlify's API, when not Netlify's own: the E2E tests' mock on this computer, which main sets
   * only in an unpackaged app (`netlifyApiFor`, #70).
   */
  netlifyApi: z
    .url({ protocol: /^http$/, hostname: /^(127\.0\.0\.1|localhost|\[::1\])$/ })
    .max(200)
    .optional(),
  /**
   * A republish's earlier deploy on Netlify, which the host may still keep (#70): made live again
   * if so, with nothing built or sent; else the site is built and published.
   */
  restore: z.string().min(1).max(200).optional(),
});

/**
 * Checks what a site's own components drew, before the gate reads it and a publish is built with it
 * (C5, #2163): its classes by what they compile to, and its HTML as a browser reads it, need what
 * only the worker has.
 */
const checkDrawingsJobSchema = z.strictObject({
  type: z.literal("check-drawings"),
  theme: themeSchema,
  drawings: ownDrawingsByKeySchema,
});

/** Checks what a site's own components drew. */
export type CheckDrawingsJob = z.infer<typeof checkDrawingsJobSchema>;

/** The drawings as a build may use them, one that can't be shown with why. */
const checkDrawingsOutcomeSchema = z.strictObject({
  type: z.literal("drawings-checked"),
  drawings: ownDrawingsByKeySchema,
});

/**
 * Reads what a component drew for its check (C8, #2166): its HTML as its code wrote it, with the
 * values it was drawn with, and its source, for the lines. Nothing of a site.
 */
const checkTriedJobSchema = z.strictObject({
  type: z.literal("check-tried"),
  source: z.string().max(COMPONENT_SOURCE_MAX),
  fields: componentDescriptorSchema.shape.fields,
  defaults: componentDescriptorSchema.shape.defaults,
  draws: z
    .array(
      z.strictObject({
        html: z.string(),
        props: z.record(z.string(), z.unknown()),
        when: componentProblemSchema.shape.when,
      }),
    )
    .max(COMPONENT_DRAWS_MAX),
});

/** Reads what a component drew for its check. */
export type CheckTriedJob = z.infer<typeof checkTriedJobSchema>;

/** What it found: a problem's words are the component's own, never logged. */
const checkTriedOutcomeSchema = z.strictObject({
  type: z.literal("tried-checked"),
  problems: z.array(componentProblemSchema).max(COMPONENT_PROBLEMS_MAX),
});

/** Publishes a site to a destination. */
export type PublishJob = z.infer<typeof publishJobSchema>;

/** Custom property names (`--text-xl`), plain ones only, as `cssVariablesUsed` gives them (6.8). */
export const cssVariableNamesSchema = z
  .array(
    z
      .string()
      .max(200)
      .regex(/^--[\w-]+$/),
  )
  .max(1000);

/** Compiles the site CSS for the canvas; a long-lived worker answers many of these (1.12). */
const compileCssJobSchema = z.strictObject({
  type: z.literal("compile-css"),
  theme: themeSchema,
  candidates: z.array(z.string()),
  ownCandidates: z.array(z.string()).optional(),
  variables: cssVariableNamesSchema.optional(),
  families: downloadedFamiliesSchema,
});

/** Compiles the site CSS for the canvas. */
export type CompileCssJob = z.infer<typeof compileCssJobSchema>;

/**
 * Lists every class the site's styles support, for the Edit panel's CSS classes field (#276). The
 * canvas styles worker answers it, from the same Tailwind setup as the site's CSS.
 */
const classCatalogueJobSchema = z.strictObject({
  type: z.literal("class-catalogue"),
  theme: themeSchema,
});

/** Lists every class the site's styles support. */
export type ClassCatalogueJob = z.infer<typeof classCatalogueJobSchema>;

/** At most this many classes in one {@link ClassCssJob}: what one view of the list shows. */
export const MAX_CLASS_CSS = 200;

/** A class name as the CSS classes field holds one: no spaces, nothing longer than this. */
export const classNameSchema = z.string().min(1).max(128).regex(/^\S+$/);

/** The CSS each class produces, for the class browser's previews and the unknown-class warning. */
const classCssJobSchema = z.strictObject({
  type: z.literal("class-css"),
  theme: themeSchema,
  classes: z.array(classNameSchema).max(MAX_CLASS_CSS),
});

/** The CSS each class produces. */
export type ClassCssJob = z.infer<typeof classCssJobSchema>;

/** An image's size in Media, before any crop. */
const imageSizeSchema = z.strictObject({ width: z.int().positive(), height: z.int().positive() });

/**
 * What Advanced mode's CSS tab asks for (3.14): one item of a page as the export writes it. The
 * canvas styles worker answers it with the pipeline's own rendering. The snapshot has no image
 * sizes, so they come with it, by Media id: no image is read.
 */
export const itemHtmlRequestSchema = z.strictObject({
  snapshot: siteSnapshotSchema,
  sizes: z.record(z.string().min(1).max(64), imageSizeSchema),
  pageId: z.string().min(1).max(64),
  nodeId: z.string().min(1).max(200),
});

/** An item of a page to write as the export would. */
export type ItemHtmlRequest = z.infer<typeof itemHtmlRequestSchema>;

const itemHtmlJobSchema = itemHtmlRequestSchema.extend({ type: z.literal("item-html") });

/** An item of a page to write as the export would, in the canvas styles worker. */
export type ItemHtmlJob = z.infer<typeof itemHtmlJobSchema>;

/**
 * Compiles one of a site's own components (6.22, ADR 0028 point 1). Only the component compiler
 * answers it, a process of its own (`worker/component-compiler.ts`): the export worker doesn't.
 */
const compileComponentJobSchema = z.strictObject({
  type: z.literal("compile-component"),
  source: z.string().max(COMPONENT_SOURCE_MAX),
});

/**
 * Checks the types of one of a site's own components (#2167, ADR 0028 point 8). Only the type check
 * answers it, a process of its own (`worker/type-check.ts`).
 */
const checkTypesJobSchema = z.strictObject({
  type: z.literal("check-types"),
  source: z.string().max(COMPONENT_SOURCE_MAX),
});

/** Bytes of any buffer kind (a Node `Buffer` too), which `z.instanceof` would narrow. */
export const bytesSchema = z.custom<Uint8Array>((value) => value instanceof Uint8Array);

/** Makes the editor's preview of a Media image (1.16); a long-lived worker answers many. */
const thumbnailJobSchema = z.strictObject({
  type: z.literal("thumbnail"),
  mimeType: z.enum(IMAGE_MIME_TYPES),
  /** The original's bytes. */
  data: bytesSchema,
});

/** Makes the editor's preview of a Media image. */
export type ThumbnailJob = z.infer<typeof thumbnailJobSchema>;

/** The worker's answer to a {@link ThumbnailJob}: a WebP, or a failure without details. */
const thumbnailOutcomeSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("thumbnail"),
    data: bytesSchema,
  }),
  z.strictObject({ type: z.literal("thumbnail-failed") }),
]);

/** The worker's answer to a {@link ThumbnailJob}. */
export type ThumbnailOutcome = z.infer<typeof thumbnailOutcomeSchema>;

/** The worker's answer to a {@link CompileCssJob}. */
const compileCssOutcomeSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("css"),
    css: z.string(),
    bodyClass: z.string(),
  }),
  z.strictObject({ type: z.literal("css-failed") }),
]);

/** The worker's answer to a {@link CompileCssJob}. */
export type CompileCssOutcome = z.infer<typeof compileCssOutcomeSchema>;

/** Either class job's failure, with no details. */
const classesFailedSchema = z.strictObject({ type: z.literal("classes-failed") });

/** The worker's answer to a {@link ClassCatalogueJob}: the classes there are, or a failure. */
const classCatalogueOutcomeSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("class-catalogue"),
    classes: z.array(classNameSchema).max(100_000),
    variants: z.array(classNameSchema).max(1_000),
    variables: cssVariableNamesSchema.max(10_000),
  }),
  classesFailedSchema,
]);

/** The worker's answer to a {@link ClassCatalogueJob}. */
export type ClassCatalogueOutcome = z.infer<typeof classCatalogueOutcomeSchema>;

/** The worker's answer to a {@link ClassCssJob}: the CSS each class makes, or a failure. */
const classCssOutcomeSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("class-css"),
    css: z.array(z.string().max(100_000).nullable()).max(MAX_CLASS_CSS),
  }),
  classesFailedSchema,
]);

/** The worker's answer to a {@link ClassCssJob}. */
export type ClassCssOutcome = z.infer<typeof classCssOutcomeSchema>;

/**
 * What else a read of a component's code gives, for its check only (C8, #2166): what's wrong with it
 * though it draws, the line of each part of its definition, and those of its effects that ask for
 * the present date or time (#3184). Left out when there's nothing. A
 * problem's `name` is the code's own text: never logged.
 */
const componentRead = {
  found: z.array(componentProblemSchema).max(COMPONENT_PROBLEMS_MAX).readonly().optional(),
  places: z.array(componentPlaceSchema).max(COMPONENT_PLACES_MAX).readonly().optional(),
  clockEffects: z.array(z.int().positive()).max(COMPONENT_PLACES_MAX).readonly().optional(),
};

/**
 * A component's compiled module, or why it's refused, by the line of its source. A refusal's `name`
 * is the module an import names, the person's own text: never logged.
 */
const compileComponentOutcomeSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("component-compiled"),
    code: z.string().max(COMPILED_COMPONENT_MAX),
    ...componentRead,
  }),
  z.strictObject({
    type: z.literal("component-refused"),
    refusals: z
      .array(
        z.strictObject({
          reason: z.enum([
            "too-long",
            "import",
            "dynamic-import",
            "require",
            "runs-text",
            "namespace",
            "syntax",
            "too-complex",
            "too-large",
          ]),
          line: z.int().positive().optional(),
          name: z.string().max(REFUSED_MODULE_NAME_MAX).optional(),
        }),
      )
      .min(1)
      .max(COMPONENT_REFUSALS_MAX)
      .readonly(),
    ...componentRead,
  }),
]);

/** What compiling a component gives, when the compiler answers. */
export type CompileComponentOutcome = z.infer<typeof compileComponentOutcomeSchema>;

/** What a component's types say is wrong with it, or that TypeScript can't read it. */
const checkTypesOutcomeSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("types-checked"),
    found: z.array(componentProblemSchema).max(COMPONENT_PROBLEMS_MAX).readonly(),
    inDescription: z.array(componentProblemSchema).max(COMPONENT_PROBLEMS_MAX).readonly(),
  }),
  z.strictObject({ type: z.literal("types-unread") }),
]);

/** An item's HTML as the export writes it (3.14), or a failure: always without details. */
const itemHtmlOutcomeSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("item-html"),
    /** `""` for a hidden item; `null` when the page or the item isn't there. */
    html: z.string().max(1_000_000).nullable(),
  }),
  z.strictObject({ type: z.literal("item-html-failed") }),
]);

/** The worker's answer to an {@link ItemHtmlJob}. */
export type ItemHtmlOutcome = z.infer<typeof itemHtmlOutcomeSchema>;

/**
 * What the export worker reports back. Failures carry only a code: no paths, no site content
 * (standards §4, logging).
 */
const exportOutcomeSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("exported"),
    pages: z.int().nonnegative(),
    files: z.int().nonnegative(),
    bytes: z.int().nonnegative(),
    /** For the export report: never logged, as they name the site's pages. */
    ...reportedWarningsSchema.shape,
    /** What a phone downloads for each page (#2286), where it could be worked out; never logged. */
    sizes: siteWeightsSchema.optional(),
    durationMs: z.number().nonnegative(),
  }),
  /** Cancelled: nothing was changed on disk (R15). */
  z.strictObject({ type: z.literal("cancelled") }),
  z.strictObject({
    type: z.literal("failed"),
    code: z.enum(EXPORT_FAILURES),
    /** A machine-readable detail such as a BuildError code; safe to log. */
    detail: z.string(),
    ...whatToFixSchema.shape,
  }),
]);

/** What the export worker reports back. */
export type ExportOutcome = z.infer<typeof exportOutcomeSchema>;

/** What a {@link PageSizesJob} reports back: the sizes, cancelled, or why the build failed. */
const pageSizesOutcomeSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("measured"), sizes: siteWeightsSchema }),
  z.strictObject({ type: z.literal("cancelled") }),
  z.strictObject({
    type: z.literal("failed"),
    code: z.enum(PAGE_SIZES_FAILURES),
    /** As an export's. */
    detail: z.string(),
    ...whatToFixSchema.shape,
  }),
]);

/** What a {@link PageSizesJob} reports back. */
export type PageSizesOutcome = z.infer<typeof pageSizesOutcomeSchema>;

/**
 * Why a publish failed (4.5): the publisher's codes (`PUBLISH_ERROR_CODES`) but `cancelled`, which
 * is an outcome of its own, then the build's, as an export's.
 */
export const PUBLISH_FAILURES = [
  ...PUBLISH_ERROR_CODES.filter(
    (code): code is Exclude<PublishErrorCode, "cancelled"> => code !== "cancelled",
  ),
  "build-failed",
  "not-drawn",
  ...NAMED_BUILD_FAILURES,
] as const;

/**
 * What a publish job reports back (ADR 0018 §1): what went up and the live site's check, with the
 * publisher's version of it (Netlify's deploy id), for main to record; cancelled, the previous site
 * left as it was, or `unsure` when the host couldn't say so (#3144); or why it failed, by its code
 * only (standards §4), `unsure` too when it may be live all the same (#3178). `partWay`: either
 * stopped with some of the changes perhaps live (#3177).
 */
const publishOutcomeSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("published"),
    /** The address the live site was checked at: none for a destination without one. */
    url: z.string().max(2048),
    uploaded: z.int().nonnegative(),
    unchanged: z.int().nonnegative(),
    removed: z.int().nonnegative(),
    /** The files the host refused to remove, if any (#3197). */
    refused: refusedPathsSchema.optional(),
    /** The publish sent nothing and removed nothing; left out when the host can't say (Netlify). */
    nothingChanged: z.literal(true).optional(),
    version: z.string().min(1).max(200).optional(),
    /** An earlier deploy made live again by the host, nothing sent (#70). */
    restored: z.literal(true).optional(),
    /** The items the build left out, if any (#2937): never for a deploy made live again as it was. */
    leftOut: reportedWarningsSchema.optional(),
    /** What a phone downloads for each page built (#2286): none for a deploy made live again. */
    sizes: siteWeightsSchema.optional(),
    check: publishCheckSchema,
    durationMs: z.number().nonnegative(),
  }),
  /** The deploy to restore is gone, and the site has its own components to draw before a build (C5). */
  z.strictObject({ type: z.literal("drawings-needed") }),
  z.strictObject({
    type: z.literal("cancelled"),
    unsure: z.literal(true).optional(),
    partWay: z.literal(true).optional(),
  }),
  z.strictObject({
    type: z.literal("failed"),
    code: z.enum(PUBLISH_FAILURES),
    unsure: z.literal(true).optional(),
    partWay: z.literal(true).optional(),
    /** A machine-readable detail such as a BuildError code; safe to log. */
    detail: z.string().max(200),
    ...whatToFixSchema.shape,
  }),
]);

/**
 * A moment of a publish after which stopping it isn't the same as not having published, told to main
 * alone, before it comes, for what it has to keep by then: `changing`, a web host's own files are
 * about to change (#3233); `may-go-live`, Netlify may make `deploy` live by itself (#3178).
 */
export const publishPointSchema = z.discriminatedUnion("point", [
  z.strictObject({ point: z.literal("changing") }),
  z.strictObject({ point: z.literal("may-go-live"), deploy: z.string().min(1).max(200) }),
]);

/** See {@link publishPointSchema}. */
export type PublishPoint = z.infer<typeof publishPointSchema>;

/** What a publish job reports back. */
export type PublishOutcome = z.infer<typeof publishOutcomeSchema>;

/** A built file's path, as the build names them: `about.html`, `assets/css/site.css`. */
const builtPathSchema = z
  .string()
  .min(1)
  .max(1024)
  .regex(/^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[^\\\0]+$/);

/** At most this many files in one preview: well above any site Webforge makes. */
const MAX_PREVIEW_FILES = 50_000;

/**
 * The preview worker's answer to a {@link PreviewJob} (3.2): the files that changed since its last
 * build and those gone, or every file (`full`) when it has none from before. A failure carries only
 * a code, as an export's does, and `problem` when it names the page or image to fix (#2859).
 */
const previewOutcomeSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("previewed"),
    full: z.boolean(),
    changed: z
      .array(z.strictObject({ path: builtPathSchema, data: bytesSchema }))
      .max(MAX_PREVIEW_FILES),
    removed: z.array(builtPathSchema).max(MAX_PREVIEW_FILES),
  }),
  z.strictObject({
    type: z.literal("preview-failed"),
    /** Safe to log; `problem` never is. */
    detail: z.string().max(200),
    problem: z
      .strictObject({ code: z.enum(NAMED_BUILD_FAILURES), ...whatToFixSchema.shape })
      .optional(),
  }),
]);

/** The preview worker's answer to a {@link PreviewJob}. */
export type PreviewOutcome = z.infer<typeof previewOutcomeSchema>;

/**
 * Each job the worker takes, by its `type`, with the outcome it answers (#1989): main checks an
 * answer against its own job's outcome, and the worker's handler for a job must return that
 * outcome, so a handler answering another kind's fails to compile, and an answer of another kind
 * that comes all the same is refused in main. A new job is one entry here and its handler.
 */
export const WORKER_JOBS = {
  export: { job: exportJobSchema, outcome: exportOutcomeSchema },
  preview: { job: previewJobSchema, outcome: previewOutcomeSchema },
  publish: { job: publishJobSchema, outcome: publishOutcomeSchema },
  "page-sizes": { job: pageSizesJobSchema, outcome: pageSizesOutcomeSchema },
  "check-drawings": { job: checkDrawingsJobSchema, outcome: checkDrawingsOutcomeSchema },
  "check-tried": { job: checkTriedJobSchema, outcome: checkTriedOutcomeSchema },
  "compile-css": { job: compileCssJobSchema, outcome: compileCssOutcomeSchema },
  "class-catalogue": { job: classCatalogueJobSchema, outcome: classCatalogueOutcomeSchema },
  "class-css": { job: classCssJobSchema, outcome: classCssOutcomeSchema },
  "item-html": { job: itemHtmlJobSchema, outcome: itemHtmlOutcomeSchema },
  thumbnail: { job: thumbnailJobSchema, outcome: thumbnailOutcomeSchema },
  "compile-component": { job: compileComponentJobSchema, outcome: compileComponentOutcomeSchema },
  "check-types": { job: checkTypesJobSchema, outcome: checkTypesOutcomeSchema },
} as const;

/** The kinds of job the utility processes take. */
export type WorkerJobType = keyof typeof WORKER_JOBS;

/** The kinds the export worker takes: all but the component compiler's (6.22) and the type check's (#2167). */
export type ExportWorkerJobType = Exclude<WorkerJobType, "compile-component" | "check-types">;

/** A job of kind `T`; its `type` named again, for a call to infer `T` from the job it's given. */
export type JobOf<T extends WorkerJobType> = z.infer<(typeof WORKER_JOBS)[T]["job"]> & {
  readonly type: T;
};

/** What the worker answers a job of kind `T`. */
export type OutcomeOf<T extends WorkerJobType> = z.infer<(typeof WORKER_JOBS)[T]["outcome"]>;

/**
 * Any job the worker accepts: {@link WORKER_JOBS}' jobs, as one union to check a message with.
 * zod builds it from a tuple, which can't be made from the map's values without losing its types.
 */
export const workerJobSchema = z.discriminatedUnion("type", [
  WORKER_JOBS.export.job,
  WORKER_JOBS.preview.job,
  WORKER_JOBS.publish.job,
  WORKER_JOBS["page-sizes"].job,
  WORKER_JOBS["check-drawings"].job,
  WORKER_JOBS["check-tried"].job,
  WORKER_JOBS["compile-css"].job,
  WORKER_JOBS["class-catalogue"].job,
  WORKER_JOBS["class-css"].job,
  WORKER_JOBS["item-html"].job,
  WORKER_JOBS.thumbnail.job,
  WORKER_JOBS["compile-component"].job,
  WORKER_JOBS["check-types"].job,
]);

/** Any job the worker accepts. */
export type WorkerJob = z.infer<typeof workerJobSchema>;

/** `true` when `A` and `B` are the same types, else `false`. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

// Checked as it compiles: the union takes every job of the map and no other, and each job's
// `type` is its key there, which is how main and the worker find its outcome and its handler.
true satisfies Same<WorkerJob, JobOf<WorkerJobType>>;
true satisfies Same<
  { [T in WorkerJobType]: z.infer<(typeof WORKER_JOBS)[T]["job"]>["type"] },
  { [T in WorkerJobType]: T }
>;
