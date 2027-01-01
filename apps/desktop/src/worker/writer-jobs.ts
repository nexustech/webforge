import { constants } from "node:fs";
import { open, readFile as readWhole, stat } from "node:fs/promises";
import type { MessagePort } from "node:worker_threads";
import { errnoOf, errorCode } from "@webforge/errors";
import { addedImage, looksLikeHeic, SiteFormatError } from "@webforge/model";
import {
  type BlobAsset,
  buildSiteFile,
  type CleanUpOptions,
  type CreateStepTimer,
  type NewAsset,
  type NewBlob,
  type NewSiteContent,
  ProjectFileError,
  ProjectStore,
  packageContent,
  readSiteZip,
  readVersionSite,
  SITE_ZIP_MAX_BYTES,
  SiteFileWriter,
  SiteZipError,
  sitePackageOf,
  siteZipContent,
  VacuumFailedError,
} from "@webforge/storage";
import { sha256 } from "@webforge/storage/hash";
import { isTextName } from "../shared/document-files.js";
import { MAX_MEDIA_BYTES } from "../shared/ipc/media.js";
import { looksLikeImage, sniffMedia } from "../shared/media-files.js";
import { ownBuffer } from "../shared/own-buffer.js";
import { readAtMost } from "../shared/read-at-most.js";
import {
  type BuildSiteOutcome,
  type CleanUpOutcome,
  type ImportSource,
  idOf,
  type PrepareOutcome,
  type PutBlobsOutcome,
  type StoreOutcome,
  storageWriterMessageSchema,
  type WriterJobType,
  type WriterOutcomeOf,
  type WriterRequestOf,
} from "../shared/storage-writer-protocol.js";

/** A file over the size limit: how it starts, which says whether it's an image, and no more. */
type TooLarge = { readonly start: Uint8Array };

/**
 * How many bytes say whether a file is an image, and a HEIC: enough for the first 12 of the brands a
 * HEIC lists. Its list may go on past them: `looksLikeHeic` stops at the bytes it's given, or at the
 * size its first box claims, whichever comes first.
 */
const START_BYTES = 64;

/**
 * The bytes of the file at `path`, read through one open handle: its size is checked on that
 * handle, and no more than the size limit is read (only its {@link TooLarge start} when it is over). `undefined` for
 * a folder, a pipe or a device, or a file that is gone (a copy pasted after the file moved). The
 * path is looked at before it is opened, and opened without waiting, so one that isn't a regular
 * file never holds the import up: opening a pipe would wait for a writer that may never come.
 */
async function readFile(path: string): Promise<Uint8Array | TooLarge | undefined> {
  const found = await stat(path).catch(() => undefined);
  if (found === undefined || !found.isFile()) {
    return undefined;
  }
  // O_NONBLOCK, where there is one: the path may have become a pipe since it was looked at.
  const flags = constants.O_RDONLY | (constants.O_NONBLOCK ?? 0);
  const handle = await open(path, flags).catch(() => undefined);
  if (handle === undefined) {
    return undefined;
  }
  try {
    const info = await handle.stat();
    if (!info.isFile()) {
      return undefined;
    }
    const data =
      info.size > MAX_MEDIA_BYTES ? undefined : await readAtMost(handle, MAX_MEDIA_BYTES);
    if (data !== undefined) return data;
    const start = new Uint8Array(START_BYTES);
    await handle.read(start, 0, START_BYTES, 0);
    return { start };
  } finally {
    await handle.close();
  }
}

/** An import read, checked and hashed, waiting to be stored. */
type Prepared = {
  readonly data: Uint8Array;
  readonly hash: string;
  readonly media: Exclude<ReturnType<typeof sniffMedia>, undefined>;
};

/** A prepared import to store, and the Media item it's the asset of. */
type PreparedItem = {
  readonly prepared: number;
  readonly mediaId: string;
  readonly originalName: string;
};

/** A prepared import as the Media item's asset it's stored as, with the hash it was prepared with. */
function assetOf({ item, data, hash, media }: Prepared & { readonly item: PreparedItem }): {
  asset: NewAsset;
  hash: string;
} {
  return {
    asset: {
      mediaId: item.mediaId,
      data,
      mime: media.mimeType,
      ...(media.kind === "image" ? { width: media.width, height: media.height } : {}),
      originalName: item.originalName,
    },
    hash,
  };
}

/** A step of a build the writer times, as its answer names it. */
type BuildSiteStep = Extract<BuildSiteOutcome, { status: "built" }>["steps"][number];

/** What the jobs write a site's file with: a {@link SiteFileWriter}, or a fake in tests. */
type FileWriter = Pick<SiteFileWriter, "putAll" | "putBlobs" | "cleanUp" | "close">;

/**
 * The storage writer's work (R13b, ADR 0013), in its thread or, for tests, on the calling one. An
 * import takes two steps:
 * - `prepare` reads the file (or takes the bytes), checks it is one Media takes (F-ED-5: a JPEG
 *   or PNG a site can use as it is, or a document) and hashes it, or says how a picture is to be
 *   converted first (#2861). The site's file isn't touched,
 *   so the main process goes on saving meanwhile, however slow the file is to read.
 * - `store` writes the prepared bytes, unmodified (X2), as a Media item's asset, in the site's
 *   file through a connection of its own, while the main process waits at the store gate.
 * Prepared bytes are kept by id until stored or discarded. `putBlobs` stores pasted or downloaded
 * files, and `cleanUp` cleans a closing site's file up, each in one step, while the main process
 * waits at the gate (#664). `buildSite` builds a New Site file whole (#2614), and `buildReadSite`
 * one from a site's ZIP or a version, read by `readSiteZip` or `readVersion` (#2751). `openWriter` is
 * for tests, and so is `aroundStep`, which runs each step of a build: a test thread stalls one there,
 * as a stalled disk would.
 */
export function createWriterJobs(
  openWriter: (path: string) => FileWriter = SiteFileWriter.open,
  aroundStep: CreateStepTimer = (_step, run) => run(),
) {
  /** `work` with a writer to the file at `sitePath`, closed after it; `undefined` if either fails. */
  const withWriter = <T>(sitePath: string, work: (writer: FileWriter) => T): T | undefined => {
    let writer: FileWriter;
    try {
      writer = openWriter(sitePath);
    } catch {
      return undefined;
    }
    try {
      return work(writer);
    } catch {
      return undefined;
    } finally {
      writer.close();
    }
  };
  const prepared = new Map<number, Prepared>();
  /**
   * The bytes prepared under each item's `prepared` id, each forgotten as it's taken; `undefined`
   * when any is missing (discarded, or prepared by a thread that has ended).
   */
  const take = (items: readonly PreparedItem[]) => {
    const ready = items.flatMap((item) => {
      const bytes = prepared.get(item.prepared);
      prepared.delete(item.prepared);
      return bytes === undefined ? [] : [{ item, ...bytes }];
    });
    return ready.length === items.length ? ready : undefined;
  };
  /**
   * Stores the imports prepared under each item's `prepared` id in one transaction, in their
   * order, all or none (#1852). Every item's prepared bytes are forgotten, stored or not.
   */
  const storeAll = (sitePath: string, items: readonly PreparedItem[]): StoreOutcome => {
    const ready = take(items);
    if (ready === undefined) {
      return { status: "failed" };
    }
    const stored = withWriter(sitePath, (writer) => writer.putAll(ready.map(assetOf)));
    return stored === undefined
      ? { status: "failed" }
      : { status: "stored", hashes: ready.map(({ hash }) => hash) };
  };
  /**
   * Builds a New Site file whole, at `sitePath` (#2614, ADR 0029): the prepared images as their
   * Media items' assets and the site's documents, in one transaction with one flush, then moved
   * into place. Every item's prepared bytes are forgotten, built or not. Answers each step's time,
   * or the error's code, never its message.
   */
  const buildSite = ({
    sitePath,
    name,
    site,
    items,
  }: WriterRequestOf<"build-site">): BuildSiteOutcome => {
    const ready = take(items);
    if (ready === undefined) {
      return { status: "failed" };
    }
    return build(sitePath, name, { assets: ready.map(assetOf), site });
  };
  /**
   * Builds a new site's file at `sitePath` whole, from `content`. Answers each step's time, or the
   * error's code, never its message.
   */
  const build = (sitePath: string, name: string, content: NewSiteContent): BuildSiteOutcome => {
    const steps: BuildSiteStep[] = [];
    const timed: CreateStepTimer = (step, run) => {
      const start = performance.now();
      try {
        return aroundStep(step, run);
      } finally {
        // Every step `buildSiteFile` takes: one storage adds that the answer can't name fails to
        // compile here, rather than leave the step times. Main rounds the times (`recordSteps`).
        if (step !== "check the new file") {
          steps.push({ step, ms: performance.now() - start, at: Date.now() });
        }
      }
    };
    try {
      const file = buildSiteFile(sitePath, name, content, timed);
      return { status: "built", steps, ...(file === undefined ? {} : { file }) };
    } catch (error) {
      return { status: "failed", code: errorCode(error) };
    }
  };
  /**
   * The sites read and waiting to be built (#2751), by the id of the message that read them. The
   * build takes what's here and never reads again: a ZIP changed on the disk since, or a version
   * deleted, changes nothing.
   */
  const read = new Map<number, NewSiteContent>();
  return {
    async prepare(
      id: number,
      fileName: string,
      source: ImportSource,
      kind?: Prepared["media"]["kind"],
    ): Promise<PrepareOutcome> {
      const data = "path" in source ? await readFile(source.path) : source.data;
      if (data === undefined) {
        return { status: "skipped" };
      }
      if ("start" in data || data.byteLength > MAX_MEDIA_BYTES) {
        // One of the other kind is said to be that: made smaller, it still couldn't go there.
        const start = "start" in data ? data.start : data;
        const isImage = looksLikeImage(start);
        if (kind === "image" && !isImage) return { status: "rejected", reason: "not-image" };
        if (kind === "file" && isImage) return { status: "rejected", reason: "not-file" };
        // Made smaller, a HEIC would only be refused again, for what it is (#2964).
        return { status: "rejected", reason: looksLikeHeic(start) ? "heic" : "too-large" };
      }
      const added = addedImage(data);
      // One the caller can't use isn't converted first.
      if (added !== undefined && kind === "file") {
        return { status: "rejected", reason: "not-file" };
      }
      if (added?.status === "refused") return { status: "rejected", reason: added.reason };
      if (added?.status === "convert") return { status: "convert", data, to: added.to };
      const media = sniffMedia(data, fileName);
      if (media === undefined) {
        if (!isTextName(fileName)) return { status: "rejected", reason: "unsupported" };
        // Saved as plain text, it still couldn't go where an image is wanted.
        return { status: "rejected", reason: kind === "image" ? "not-image" : "not-text" };
      }
      if (kind === "image" && media.kind !== "image") {
        return { status: "rejected", reason: "not-image" };
      }
      const hash = sha256(data);
      prepared.set(id, { data, hash, media });
      return { status: "prepared", token: id, hash, size: data.byteLength, media: { ...media } };
    },
    store(
      id: number,
      at: { readonly sitePath: string; readonly mediaId: string; readonly originalName: string },
    ): StoreOutcome {
      return storeAll(at.sitePath, [
        { prepared: id, mediaId: at.mediaId, originalName: at.originalName },
      ]);
    },
    buildSite,
    /** Reads and checks the site's ZIP at `path` (4.7), and keeps it under `id`. */
    async readSiteZip(id: number, path: string): Promise<WriterOutcomeOf<"read-site-zip">> {
      try {
        // Its size first, so one too large is never read.
        const { size } = await stat(path);
        if (size > SITE_ZIP_MAX_BYTES) return { status: "refused", reason: "too-large" };
        const zip = readSiteZip(await readWhole(path));
        read.set(id, siteZipContent(zip));
        return { status: "read", token: id, name: zip.name };
      } catch (error) {
        if (error instanceof SiteZipError) return { status: "refused", reason: error.code };
        if (errnoOf(error) === "ENOENT") return { status: "not-found" };
        return { status: "failed", code: errorCode(error) };
      }
    },
    /** Reads version `version` of the site at `sitePath` with what it reaches (4.6), as `id`. */
    readVersion(id: number, sitePath: string, version: string): WriterOutcomeOf<"read-version"> {
      let store: ProjectStore | undefined;
      try {
        // Its content checked, as every opening's is, but not the whole file again, which main did as
        // it opened the site: that's one long statement, and stopping the thread waits for it.
        store = ProjectStore.openWithoutQuickCheck(sitePath);
        const found = readVersionSite(store, version);
        if (found.status === "not-found") return { status: "not-found" };
        if (found.status === "unreadable") {
          return { status: "unreadable", code: errorCode(found.error) };
        }
        read.set(id, packageContent(sitePackageOf(store, found.site)));
        return { status: "read", token: id };
      } catch (error) {
        return { status: "failed", code: errorCode(error) };
      } finally {
        store?.close();
      }
    },
    /**
     * Whether this version can read the backup at `path` (#3164). Its content is checked, but not
     * the whole file, which would take minutes of a slow disk over five large backups: the one
     * that's restored is checked whole as it opens.
     */
    checkSite(path: string): WriterOutcomeOf<"check-site"> {
      let store: ProjectStore | undefined;
      try {
        store = ProjectStore.openWithoutQuickCheck(path);
        // It opens one, which opening a site refuses; reading a site from before the floor fails.
        if (store.info.newerFormat) return { status: "newer", code: "newer-format" };
        if (!store.isEmpty()) store.readSite();
        return { status: "readable" };
      } catch (error) {
        const refused = error instanceof ProjectFileError || error instanceof SiteFormatError;
        const code = errorCode(error);
        if (!refused) return { status: "failed", code };
        return { status: error.code === "newer-format" ? "newer" : "unreadable", code };
      } finally {
        store?.close();
      }
    },
    /** Builds a new site's file from what was read under `token`, which is used up. */
    buildReadSite({
      read: token,
      sitePath,
      name,
    }: WriterRequestOf<"build-read-site">): BuildSiteOutcome {
      const content = read.get(token);
      read.delete(token);
      return content === undefined ? { status: "failed" } : build(sitePath, name, content);
    },
    discard(id: number): void {
      prepared.delete(id);
    },
    putBlobs(sitePath: string, blobs: readonly NewBlob[], asset?: BlobAsset): PutBlobsOutcome {
      const hashes = withWriter(sitePath, (writer) => writer.putBlobs(blobs, asset));
      return hashes === undefined ? { status: "failed" } : { status: "put", hashes };
    },
    cleanUp(sitePath: string, options: CleanUpOptions = {}): CleanUpOutcome {
      // A VACUUM that failed after the collection committed says so (#2255).
      let collected = false;
      const report = withWriter(sitePath, (writer) => {
        try {
          return writer.cleanUp(options);
        } catch (error) {
          if (error instanceof VacuumFailedError) collected = true;
          throw error;
        }
      });
      if (report !== undefined) return { status: "cleaned", ...report };
      return collected ? { status: "failed", collected } : { status: "failed" };
    },
  };
}

/** See {@link createWriterJobs}. */
export type WriterJobs = ReturnType<typeof createWriterJobs>;

/**
 * A handler for each job of the storage writer (`WRITER_JOBS`), answering the outcome it pairs
 * with that job: one that answers another kind's fails to compile. Each is given its request, and
 * the id of the message that asked, which `prepare` keeps the bytes under as their token: ids are
 * the main process's, so a token outlives a thread that ended, and never names another's bytes.
 */
export type WriterHandlers = {
  readonly [T in WriterJobType]: (
    request: WriterRequestOf<T>,
    id: number,
  ) => WriterOutcomeOf<T> | Promise<WriterOutcomeOf<T>>;
};

/**
 * The writer's jobs as handlers, by kind (#1989): the thread's and, in tests, the inline writer's
 * (`inlineStorageWriter`), so both do a job the same way. A new job is one `WRITER_JOBS` entry and
 * one handler here.
 */
export function writerHandlers(jobs: WriterJobs): WriterHandlers {
  return {
    prepare: ({ fileName, source, kind }, id) => jobs.prepare(id, fileName, source, kind),
    store: ({ prepared, ...target }) => jobs.store(prepared, target),
    "put-blobs": ({ sitePath, blobs, asset }) => jobs.putBlobs(sitePath, blobs, asset),
    "clean-up": ({ sitePath, ...options }) => jobs.cleanUp(sitePath, options),
    "build-site": (request) => jobs.buildSite(request),
    "read-site-zip": ({ path }, id) => jobs.readSiteZip(id, path),
    "read-version": ({ sitePath, version }, id) => jobs.readVersion(id, sitePath, version),
    "build-read-site": (request) => jobs.buildReadSite(request),
    "check-site": ({ path }) => jobs.checkSite(path),
  };
}

/** What of a job's outcome can move to the main process: the bytes of a picture to convert. */
const movable = (outcome: WriterOutcomeOf<WriterJobType>): ArrayBuffer[] =>
  outcome.status === "convert" ? ownBuffer(outcome.data) : [];

/**
 * Answers the main process's messages on `port` with `jobs` (ADR 0013): the thread's loop, and a
 * test thread's, whose jobs stall a step on purpose (#2614).
 */
export function serveWriter(port: MessagePort, jobs: WriterJobs): void {
  const handlers = writerHandlers(jobs);
  port.on("message", (message: unknown) => {
    const parsed = storageWriterMessageSchema.safeParse(message);
    if (!parsed.success) {
      // Answer what can be answered: a job the main process waits for would otherwise hold the
      // store gate for ever (#664), as a put-blobs past the protocol's limits would.
      const id = idOf(message);
      if (id !== undefined) port.postMessage({ id, outcome: { status: "failed" } });
      return;
    }
    if (parsed.data.type === "discard") {
      jobs.discard(parsed.data.prepared);
      return;
    }
    const { id, type, ...request } = parsed.data;
    // TypeScript can't link the handler looked up to its request; `WriterHandlers` types each one.
    const handle = handlers[type] as (
      each: typeof request,
      id: number,
    ) => WriterOutcomeOf<WriterJobType> | Promise<WriterOutcomeOf<WriterJobType>>;
    // A job that throws, sync or not, is answered as failed, as one that can't be read is.
    void Promise.resolve()
      .then(() => handle(request, id))
      .then(
        // A picture to convert goes back whole (#2861): moved, not copied.
        (outcome) => port.postMessage({ id, outcome }, movable(outcome)),
        () => port.postMessage({ id, outcome: { status: "failed" } }),
      );
  });
}
