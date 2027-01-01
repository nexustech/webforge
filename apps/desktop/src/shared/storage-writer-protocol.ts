import {
  FILE_MIME_TYPES,
  IMAGE_MIME_TYPES,
  type ImageConversion,
  sha256HexSchema,
  siteDocSchema,
} from "@webforge/model";
import { z } from "zod";
import { failureCodeSchema } from "./error-details.js";
import { FILE_REFUSALS } from "./file-refusals.js";

// Messages between the main process and the storage writer thread (R13b, ADR 0013). An import
// takes two steps: the thread prepares it (reads, checks and hashes the file) while the main
// process goes on using the site's file, then stores it while the main process waits at the store
// gate. Pasted and downloaded files are stored in one step, and so is the clean-up as a site
// closes (#664), each with the gate's exclusive side. A site's ZIP and a version are opened as a new
// site in two steps too (#2751): read, then built. A backup is checked in one (#3164). Both sides
// parse what they receive.

/** Where an import's bytes come from: a file the main process found (never the renderer), or bytes. */
const importSourceSchema = z.union([
  z.strictObject({ path: z.string().min(1) }),
  z.strictObject({ data: z.custom<Uint8Array>((value) => value instanceof Uint8Array) }),
]);

/** See {@link importSourceSchema}. */
export type ImportSource = z.infer<typeof importSourceSchema>;

/** What Media learnt of a file it takes: an image and its size, or a document. */
const mediaSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("image"),
    mimeType: z.enum(IMAGE_MIME_TYPES),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  }),
  z.strictObject({ kind: z.literal("file"), mimeType: z.enum(FILE_MIME_TYPES) }),
]);

const hashSchema = sha256HexSchema;

/** The most files one job stores: a new site's template images, or a paste's files. */
const MAX_FILES = 1000;

const bytesSchema = z.custom<Uint8Array>((value) => value instanceof Uint8Array);

/** A Media item's facts, recorded as its asset: what `ProjectStore.putAsset` takes but the bytes. */
const blobAssetSchema = z.strictObject({
  mediaId: z.string().min(1).max(100),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  originalName: z.string().min(1).max(255),
});

/** A message's id: its answer carries it back, and a prepared import is kept under it. */
const idSchema = z.number().int();

/** Read, check and hash a file, and keep its bytes under this message's id, as its token. */
const prepareRequestSchema = z.strictObject({
  fileName: z.string().min(1).max(255),
  source: importSourceSchema,
  /** The only kind of file wanted (#2752): one of another kind is refused. */
  kind: z.enum(["image", "file"]).optional(),
});

/** Store the bytes prepared under `prepared` as Media item `mediaId`'s asset in `sitePath`. */
const storeRequestSchema = z.strictObject({
  prepared: idSchema,
  sitePath: z.string().min(1),
  mediaId: z.string().min(1).max(100),
  originalName: z.string().min(1).max(255),
});

/**
 * Build a New Site file at `sitePath`, whole, named `name`: the bytes prepared under each item's
 * `prepared` as its Media item's asset, in the order given, and `site`'s documents, then moved
 * into place over whatever was there (#2614, ADR 0029). The file isn't the open site's, and
 * nothing else has it open. The Blank template has no images.
 */
const buildSiteRequestSchema = z.strictObject({
  sitePath: z.string().min(1),
  name: z.string().min(1).max(200),
  site: siteDocSchema,
  items: z
    .array(
      z.strictObject({
        prepared: idSchema,
        mediaId: z.string().min(1).max(100),
        originalName: z.string().min(1).max(255),
      }),
    )
    .max(MAX_FILES),
});

/** Read and check the site's ZIP at `path` (4.7), and keep it under this message's id, as its token. */
const readSiteZipRequestSchema = z.strictObject({ path: z.string().min(1) });

/**
 * Read version `version` of the site at `sitePath`, with what it reaches (4.6), and keep it under this
 * message's id, as its token. Reads only, through a connection of its own, which locks the file
 * for reading: the main process holds the open site's store gate alone meanwhile.
 */
const readVersionRequestSchema = z.strictObject({
  sitePath: z.string().min(1),
  version: z.string().min(1).max(100),
});

/**
 * Say whether this version can read the backup at `path` (#3164), before it's offered in place of a
 * site that won't open. Reads only, and leaves nothing beside it. Never the open site's file, so it
 * takes no store gate.
 */
const checkSiteRequestSchema = z.strictObject({ path: z.string().min(1) });

/**
 * Build a new site's file at `sitePath`, whole, named `name`, from what was read under `read`, then
 * move it into place over whatever was there (#2751, ADR 0029). What was read is used up.
 */
const buildReadSiteRequestSchema = z.strictObject({
  read: idSchema,
  sitePath: z.string().min(1),
  name: z.string().min(1).max(200),
});

/**
 * Store these files' bytes in `sitePath`, all or none: a pasted Media item's, as its asset when
 * `asset` says so, or the files the site's code downloaded (3.9). A file with a `hash` is
 * refused, with nothing stored, unless its bytes have it.
 */
const putBlobsRequestSchema = z.strictObject({
  sitePath: z.string().min(1),
  blobs: z
    .array(
      z.strictObject({
        data: bytesSchema,
        mime: z.string().min(1).max(255),
        hash: hashSchema.optional(),
      }),
    )
    .min(1)
    .max(MAX_FILES),
  asset: blobAssetSchema.optional(),
});

/**
 * Clean `sitePath` up: garbage collection, then a VACUUM when it pays as its site closes, or
 * whenever any of it is free for Version History's Clean up (`vacuum: "always"`), keeping the
 * blobs in `keep` (4.6). Each option is left out rather than `undefined`, so a request is the
 * `CleanUpOptions` it names as it is, with no mapping on either side.
 */
const cleanUpRequestSchema = z.strictObject({
  sitePath: z.string().min(1),
  keep: z.array(hashSchema).max(1_000_000).exactOptional(),
  vacuum: z.enum(["bounded", "always"]).exactOptional(),
  /** The site was changed this opening, so a close may give back space left free (#2247). */
  edited: z.boolean().exactOptional(),
});

/** How a picture is to be made usable (#2861). */
const conversionSchema: z.ZodType<ImageConversion> = z.strictObject({
  mimeType: z.enum(IMAGE_MIME_TYPES),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  orientation: z.number().int().min(1).max(8),
  why: z.strictObject({ type: z.boolean(), size: z.enum(["large", "tall"]).exactOptional() }),
});

/**
 * What came of preparing an import:
 * - `prepared`: the thread holds its bytes, which hash to `hash`, for storing by `token`;
 * - `convert`: a picture a site can't use as it is (#2861): its bytes, which the thread doesn't
 *   keep, and what to make of them. What's made is prepared in its place;
 * - `rejected`: Media doesn't take it, and why;
 * - `skipped`: not a file to import, such as a folder, a pipe, or a file that is gone;
 * - `failed`: it couldn't be read.
 */
const prepareOutcomeSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("prepared"),
    /** Which prepared bytes the writer keeps for it: the id of the message that prepared it. */
    token: idSchema,
    hash: hashSchema,
    size: z.number().int().nonnegative(),
    media: mediaSchema,
  }),
  z.strictObject({ status: z.literal("convert"), data: bytesSchema, to: conversionSchema }),
  z.strictObject({
    status: z.literal("rejected"),
    reason: z.enum(FILE_REFUSALS),
  }),
  z.strictObject({ status: z.literal("skipped") }),
  z.strictObject({ status: z.literal("failed") }),
]);

/** See {@link prepareOutcomeSchema}. */
export type PrepareOutcome = z.infer<typeof prepareOutcomeSchema>;

/** An import the writer has read, checked and hashed, ready to store by its `token`. */
export type PreparedImport = Extract<PrepareOutcome, { status: "prepared" }>;

/**
 * What came of storing prepared imports: in the file as the items' assets, with their bytes'
 * hashes in order, or not.
 */
const storeOutcomeSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("stored"), hashes: z.array(hashSchema).max(MAX_FILES) }),
  z.strictObject({ status: z.literal("failed") }),
]);

/** See {@link storeOutcomeSchema}. */
export type StoreOutcome = z.infer<typeof storeOutcomeSchema>;

/** The steps of building a new site's file the writer times, under the names main records them by. */
const BUILD_SITE_STEPS = [
  "make the file",
  "store the images",
  "save the site",
  "flush the new file",
  "move into place",
] as const;

/**
 * What came of building a new site's file: built, with each step's time and when it ended (ms since
 * 1970), for the E2E tests' step times (#1560); or not, with the error's code when there was one.
 */
const buildSiteOutcomeSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("built"),
    steps: z
      .array(
        z.strictObject({
          step: z.enum(BUILD_SITE_STEPS),
          ms: z.number().nonnegative(),
          at: z.number().nonnegative(),
        }),
      )
      .max(BUILD_SITE_STEPS.length),
    /** Which file it is, as storage's `fileIdentity` tells it; none when that can't be told (#3162). */
    file: z.string().max(200).exactOptional(),
  }),
  z.strictObject({ status: z.literal("failed"), code: failureCodeSchema.exactOptional() }),
]);

/** See {@link buildSiteOutcomeSchema}. */
export type BuildSiteOutcome = z.infer<typeof buildSiteOutcomeSchema>;

/**
 * What came of reading a site's ZIP: `read`, held by the thread under `token`, and the site's name;
 * `refused`, as `SiteZipError` says why; or `not-found`, no file there.
 */
const readSiteZipOutcomeSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("read"), token: idSchema, name: z.string().min(1) }),
  z.strictObject({
    status: z.literal("refused"),
    reason: z.enum(["not-a-site-zip", "damaged", "newer-format", "older-format", "too-large"]),
  }),
  z.strictObject({ status: z.literal("not-found") }),
  z.strictObject({ status: z.literal("failed"), code: failureCodeSchema.exactOptional() }),
]);

/**
 * What came of reading a version: `read`, held by the thread under `token`; `not-found`, no such
 * version; or `unreadable`, not a site this Webforge opens, with the code of what reading it threw.
 */
const readVersionOutcomeSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("read"), token: idSchema }),
  z.strictObject({ status: z.literal("not-found") }),
  z.strictObject({ status: z.literal("unreadable"), code: failureCodeSchema.exactOptional() }),
  z.strictObject({ status: z.literal("failed"), code: failureCodeSchema.exactOptional() }),
]);

/**
 * What came of checking a backup: this version can read it; or can't, with the code of why, `newer`
 * when a newer version can; or `failed`, nobody knows, as when the disk can't be read.
 */
const checkSiteOutcomeSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("readable") }),
  z.strictObject({ status: z.literal("newer"), code: failureCodeSchema.exactOptional() }),
  z.strictObject({ status: z.literal("unreadable"), code: failureCodeSchema.exactOptional() }),
  z.strictObject({ status: z.literal("failed"), code: failureCodeSchema.exactOptional() }),
]);

/** What came of storing files' bytes: their hashes, in order, or not stored. */
const putBlobsOutcomeSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("put"), hashes: z.array(hashSchema).max(MAX_FILES) }),
  z.strictObject({ status: z.literal("failed") }),
]);

/** See {@link putBlobsOutcomeSchema}. */
export type PutBlobsOutcome = z.infer<typeof putBlobsOutcomeSchema>;

/** What came of cleaning a site's file up: what it removed and whether it shrank, or not. */
const cleanUpOutcomeSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("cleaned"),
    blobs: z.number().int().nonnegative(),
    bytes: z.number().int().nonnegative(),
    assets: z.number().int().nonnegative(),
    vacuumed: z.boolean(),
    /** How many bytes the file gave back to the disk. */
    freedBytes: z.number().int().nonnegative(),
  }),
  /**
   * Not cleaned. `collected` when its collection committed and only the VACUUM after it failed
   * (a full disk, #2255): nothing it would remove is left, but the space wasn't given back.
   */
  z.strictObject({ status: z.literal("failed"), collected: z.literal(true).exactOptional() }),
]);

/** See {@link cleanUpOutcomeSchema}. */
export type CleanUpOutcome = z.infer<typeof cleanUpOutcomeSchema>;

/**
 * Each job the storage writer takes, by its `type`, with the outcome it answers (#1989): main
 * checks an answer against its own job's outcome, so one of another kind fails that job, and the
 * thread's handler for a job must return that outcome, so one answering another kind's fails to
 * compile. Every outcome has a `failed`, which a job the thread can't do answers. A new job is one
 * entry here and its handler (`writerHandlers`). Forgetting a prepared import (`discard`) is no
 * job: it is never answered.
 */
export const WRITER_JOBS = {
  prepare: { request: prepareRequestSchema, outcome: prepareOutcomeSchema },
  store: { request: storeRequestSchema, outcome: storeOutcomeSchema },
  "put-blobs": { request: putBlobsRequestSchema, outcome: putBlobsOutcomeSchema },
  "clean-up": { request: cleanUpRequestSchema, outcome: cleanUpOutcomeSchema },
  "build-site": { request: buildSiteRequestSchema, outcome: buildSiteOutcomeSchema },
  "read-site-zip": { request: readSiteZipRequestSchema, outcome: readSiteZipOutcomeSchema },
  "read-version": { request: readVersionRequestSchema, outcome: readVersionOutcomeSchema },
  "build-read-site": { request: buildReadSiteRequestSchema, outcome: buildSiteOutcomeSchema },
  "check-site": { request: checkSiteRequestSchema, outcome: checkSiteOutcomeSchema },
} as const;

/** The kinds of job the storage writer takes. */
export type WriterJobType = keyof typeof WRITER_JOBS;

/** What a job of kind `T` asks of the writer: its message, but for its `id` and `type`. */
export type WriterRequestOf<T extends WriterJobType> = z.infer<(typeof WRITER_JOBS)[T]["request"]>;

/** What the writer answers a job of kind `T`. */
export type WriterOutcomeOf<T extends WriterJobType> = z.infer<(typeof WRITER_JOBS)[T]["outcome"]>;

/**
 * A message to the thread, with the id its answer carries back: {@link WRITER_JOBS}' requests,
 * each with its `type` and an `id`, as one union to check a message with, and `discard`. zod
 * builds it from a tuple, which can't be made from the map's values without losing its types.
 */
export const storageWriterMessageSchema = z.discriminatedUnion("type", [
  WRITER_JOBS.prepare.request.extend({ id: idSchema, type: z.literal("prepare") }),
  WRITER_JOBS.store.request.extend({ id: idSchema, type: z.literal("store") }),
  WRITER_JOBS["put-blobs"].request.extend({ id: idSchema, type: z.literal("put-blobs") }),
  WRITER_JOBS["clean-up"].request.extend({ id: idSchema, type: z.literal("clean-up") }),
  WRITER_JOBS["build-site"].request.extend({ id: idSchema, type: z.literal("build-site") }),
  WRITER_JOBS["read-site-zip"].request.extend({ id: idSchema, type: z.literal("read-site-zip") }),
  WRITER_JOBS["read-version"].request.extend({ id: idSchema, type: z.literal("read-version") }),
  WRITER_JOBS["build-read-site"].request.extend({
    id: idSchema,
    type: z.literal("build-read-site"),
  }),
  WRITER_JOBS["check-site"].request.extend({ id: idSchema, type: z.literal("check-site") }),
  /** Forget the bytes prepared under `prepared`: the import goes no further. Never answered. */
  z.strictObject({ id: idSchema, type: z.literal("discard"), prepared: idSchema }),
]);

/** See {@link storageWriterMessageSchema}. */
type StorageWriterMessage = z.infer<typeof storageWriterMessageSchema>;

/** `true` when `A` and `B` are the same types, else `false`. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

// Checked as it compiles: the union takes every job of the map, by its key, and `discard`, and no
// other; and every job's outcome has the `failed` an unanswered or unreadable job becomes.
true satisfies Same<
  Exclude<StorageWriterMessage, { type: "discard" }>,
  { [T in WriterJobType]: { id: number; type: T } & WriterRequestOf<T> }[WriterJobType]
>;
true satisfies Same<
  { [T in WriterJobType]: { status: "failed" } extends WriterOutcomeOf<T> ? true : false },
  { [T in WriterJobType]: true }
>;

/** An answer from the thread, to the message with its id: an outcome of that message's job. */
export const storageWriterAnswerSchema = z.strictObject({ id: idSchema, outcome: z.unknown() });

/** The id a message carries, if it carries one: to answer, or settle, one that doesn't parse. */
export function idOf(message: unknown): number | undefined {
  if (typeof message !== "object" || message === null || !("id" in message)) return undefined;
  return typeof message.id === "number" ? message.id : undefined;
}

/**
 * `answer` as the outcome of a job of kind `type`, or that job's `failed` when it isn't one: an
 * answer that doesn't parse, another kind's, or none at all.
 */
export function writerOutcome<T extends WriterJobType>(
  type: T,
  answer: unknown,
): WriterOutcomeOf<T> {
  const parsed = WRITER_JOBS[type].outcome.safeParse(answer);
  // TypeScript can't link the schema looked up to its kind; `WRITER_JOBS` pairs them, and every
  // outcome has a `failed` (checked above).
  return (parsed.success ? parsed.data : { status: "failed" }) as WriterOutcomeOf<T>;
}
