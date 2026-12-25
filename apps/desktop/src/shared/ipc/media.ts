import { mediaMetaSchema, sha256HexSchema } from "@webforge/model";
import { z } from "zod";
import { FILE_REFUSALS } from "../file-refusals.js";
import type { DomainApi } from "../ipc-api.js";
import type { IpcEvent } from "../ipc-event.js";
import { sessionIdSchema, siteFailure } from "./project.js";
import { operationIdSchema } from "./site.js";

/** The most thumbnails one `media:prepare-thumbnails` asks for: as many as main keeps (#1682). */
export const MAX_PREPARED_THUMBNAILS = 300;

/**
 * The largest file Media takes (F-ED-5): 50,000,000 bytes, so a file over that is refused. Its
 * message says "50 MB", as the editor writes this size (`formatFileSize`, #1732), and a test keeps
 * the two the same (#1775). A file just over, shown rounded as "50 MB" too, is refused all the same.
 */
export const MAX_MEDIA_BYTES = 50_000_000;

/** How many files one import takes, so one drop can't hold the main process for long. */
export const MAX_MEDIA_FILES = 50;

/**
 * The most bytes one `media:import` request carries, so a large drop never travels as one huge
 * IPC message; the renderer sends a large drop in several requests.
 */
export const MAX_IMPORT_REQUEST_BYTES = 2 * MAX_MEDIA_BYTES;

/** A file dropped on Webforge: its name on the user's computer and its bytes, never its path. */
const droppedFileSchema = z.strictObject({
  fileName: z
    .string()
    .min(1)
    .max(255)
    .regex(/^[^/\\]+$/),
  data: z
    .custom<Uint8Array>((value) => value instanceof Uint8Array)
    .refine((data) => data.byteLength <= MAX_MEDIA_BYTES),
});

/**
 * What Media's file dialog is opened for (#2752): how many files the person can choose, and of
 * which kind. Each caller says both, so none takes files it would then drop without a word.
 */
export const mediaWantedSchema = z.strictObject({
  files: z.enum(["one", "several"]),
  kind: z.enum(["image", "file", "any"]),
});

/** See {@link mediaWantedSchema}. */
export type MediaWanted = z.infer<typeof mediaWantedSchema>;

/** Why a file wasn't imported; the others in the same import still are. */
export const rejectedFileSchema = z.strictObject({
  fileName: z.string().min(1).max(255),
  /**
   * - `unsupported`: not a file Media takes, judged by its bytes.
   * - `too-large`: over 50 MB or 50 megapixels.
   * - `not-text`: named as plain text or CSV, but not text (another kind of file renamed).
   * - `not-image`, `not-file`: one Media takes, but a document where an image was wanted, or an
   *   image where a document was (#2752).
   */
  reason: z.enum(FILE_REFUSALS),
});

/** A file that wasn't imported, and why. */
export type RejectedFile = z.infer<typeof rejectedFileSchema>;

/**
 * Outcome of an import. Each imported file is stored, unmodified, in the open site's file and comes
 * back as a Media item for the renderer to add to the site, as one undoable step. Its `name` is
 * made from the file name; the renderer makes it unique among the site's Media.
 */
const importResultSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("imported"),
    items: z.array(mediaMetaSchema),
    rejected: z.array(rejectedFileSchema),
  }),
  z.strictObject({ status: z.literal("canceled") }),
  // `stale-session`: another site opened since the renderer loaded (R6).
  siteFailure("read-only", "unknown"),
]);

/** Outcome of an import. */
export type MediaImportResult = z.infer<typeof importResultSchema>;

/**
 * Images in Media show in the editor through this scheme, never by file path (1.16):
 * `webforge-media://thumbnail/<hash>` for a preview, `webforge-media://original/<hash>`.
 */
export const MEDIA_SCHEME = "webforge-media";

/** Where the editor shows a Media image: its thumbnail, or its original bytes. */
export function mediaImageUrl(item: { readonly hash: string }, size: "thumbnail" | "original") {
  return `${MEDIA_SCHEME}://${size}/${item.hash}`;
}

/** IPC channels of the `media` domain (`media:*`). */
export const mediaChannels = {
  /**
   * Imports files dropped on Webforge (F-ED-5) into the open site's file, if it is still the
   * opening `sessionId` names.
   */
  import: {
    channel: "media:import",
    request: z.tuple([
      sessionIdSchema,
      z
        .array(droppedFileSchema)
        .min(1)
        .max(MAX_MEDIA_FILES)
        .refine(
          (files) =>
            files.reduce((total, file) => total + file.data.byteLength, 0) <=
            MAX_IMPORT_REQUEST_BYTES,
        ),
    ]),
    response: importResultSchema,
  },
  /**
   * Asks for the files `wanted` with a native dialog, then imports them, as `import` does: only if
   * the open site is still the opening `sessionId` names. As operation `operationId` (A14, #2748): its
   * progress (`chooseProgress`) and its cancel (`cancelChoose`) name it, and an id already under
   * way is refused (`canceled`).
   */
  choose: {
    channel: "media:choose",
    request: z.tuple([sessionIdSchema, operationIdSchema, mediaWantedSchema]),
    response: importResultSchema,
  },
  /**
   * Stops adding the files of `choose` `operationId`, if it is under way: before its next file, and
   * it answers `imported` with the files that came in before then. No other operation stops.
   */
  cancelChoose: {
    channel: "media:cancel-choose",
    request: z.tuple([operationIdSchema]),
    response: z.null(),
  },
  /**
   * Makes the thumbnails of the open site's images, by hash and newest first, in the background
   * (#1682), for the editor to find made. Answers at once; nothing is made for another opening.
   */
  prepareThumbnails: {
    channel: "media:prepare-thumbnails",
    request: z.tuple([sessionIdSchema, z.array(sha256HexSchema).max(MAX_PREPARED_THUMBNAILS)]),
    response: z.null(),
  },
} as const;

/**
 * The calls `media`'s hand-written `importFiles` makes (#1987), keyed by method: not a method of
 * `window.webforge.media` itself, as the preload reads the dropped files' paths first.
 */
export const mediaInternalChannels = {
  /**
   * Imports dropped files by the paths the operating system gave the preload for them (R13b): the
   * main process reads them, so their bytes never cross IPC. The renderer itself never sees a
   * path; the preload sends only those of real dropped files (`webUtils.getPathForFile`).
   */
  importPaths: {
    channel: "media:import-paths",
    request: z.tuple([
      sessionIdSchema,
      z.array(z.string().min(1).max(4096)).min(1).max(MAX_MEDIA_FILES),
    ]),
    response: importResultSchema,
  },
} as const;

/** How far adding the chosen files has come: `done` of `total`, told from 0 once they're chosen. */
const chooseProgressSchema = z.strictObject({
  done: z.number().int().min(0).max(MAX_MEDIA_FILES),
  total: z.number().int().min(1).max(MAX_MEDIA_FILES),
});

/** How far adding the chosen files has come. */
export type ChooseProgress = z.infer<typeof chooseProgressSchema>;

/** Messages the main process sends to the renderer in the `media` domain. */
export const mediaEvents = {
  /** How far `choose` `operationId` has come, from the moment the files are chosen (#2748). */
  chooseProgress: {
    channel: "media:choose-progress",
    args: z.tuple([operationIdSchema, chooseProgressSchema]),
  },
} as const satisfies Record<string, IpcEvent>;

/** `window.webforge.media`. One method for each of its calls (#1987). */
export type MediaApi = DomainApi<
  typeof mediaChannels,
  {
    /** Calls `listener` with each `choose`'s progress, by its operation. Returns a stop function. */
    readonly onChooseProgress: (
      listener: (operationId: string, progress: ChooseProgress) => void,
    ) => () => void;
    /**
     * Imports dropped `files` by their paths on this computer (R13b): the preload reads each one's
     * path, and main reads the files. `withoutPath` lists the files that had none, by index.
     */
    readonly importFiles: (
      sessionId: string,
      files: readonly File[],
    ) => Promise<{ readonly result: MediaImportResult; readonly withoutPath: readonly number[] }>;
  }
>;
