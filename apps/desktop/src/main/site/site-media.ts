import {
  FILE_MIME_TYPES,
  IMAGE_MIME_TYPES,
  type ImageConversion,
  type MediaMeta,
} from "@webforge/model";
import type { BlobAsset, NewBlob, StoredBlob } from "@webforge/storage";
import type { StaleReason } from "../../shared/ipc/project.js";
import type {
  ImportSource,
  PreparedImport,
  PrepareOutcome,
} from "../../shared/storage-writer-protocol.js";
import { BUNDLE_MIME_TYPES } from "../bundle/bundle-download.js";
import { log } from "../log.js";
import type { SiteStore } from "./site-store.js";

/** The blob types a Media item's file can have; documents (JSON) are never served as media. */
const MEDIA_MIME_TYPES: ReadonlySet<string> = new Set([...IMAGE_MIME_TYPES, ...FILE_MIME_TYPES]);

/** Outcome of storing an imported file in the open site. */
export type StoreAssetResult =
  | { readonly status: "stored"; readonly hash: string }
  | { readonly status: "failed"; readonly reason: StaleReason | "read-only" | "unknown" };

/** What came of storing files' bytes in the open site: their hashes, in order, or why not. */
export type StoreBlobsResult =
  | { readonly status: "stored"; readonly hashes: readonly string[] }
  | { readonly status: "failed"; readonly reason: StaleReason | "read-only" | "unknown" };

/**
 * What came of importing a file into the open site (R13b): stored, with what the storage writer
 * learnt of it, and the name it's stored by; not a file Media takes; not a file at all; stopped;
 * or why it couldn't be stored. A picture made usable (#2861) says how, with `conversion`.
 */
export type ImportFileResult =
  | ({
      readonly status: "stored";
      readonly fileName: string;
      readonly conversion?: ImageConversion;
    } & Omit<PreparedImport, "status" | "token">)
  | { readonly status: "canceled" }
  | Extract<PrepareOutcome, { status: "rejected" | "skipped" }>
  | Extract<StoreAssetResult, { status: "failed" }>;

/** Where an imported file's bytes come from: a file the main process found, or bytes. */
export type { ImportSource };

/** The bytes of a Media file in the site, by hash: Media's files and the site code's (3.9), never a document. */
export function readMedia(site: SiteStore, hash: string): Promise<StoredBlob | undefined> {
  return site.withStore(
    "shared",
    (store) => {
      const blob = store.readBlob(hash);
      return blob !== undefined &&
        (MEDIA_MIME_TYPES.has(blob.mime) || BUNDLE_MIME_TYPES.has(blob.mime))
        ? blob
        : undefined;
    },
    () => undefined,
  );
}

function importFailed(): Extract<StoreAssetResult, { status: "failed" }> {
  log.error("Webforge could not store an imported file");
  return { status: "failed", reason: "unknown" };
}

/** How a file is imported: see {@link importFile}. */
export type ImportFileOptions = {
  /** The only kind of file wanted (#2752). */
  readonly kind?: MediaMeta["kind"];
  /** Stops it while its picture is converted; past that it's stored. */
  readonly signal?: AbortSignal;
};

/** The ending each type of picture is stored with. */
const ENDINGS = { "image/jpeg": ".jpg", "image/png": ".png" } as const;

/** `fileName` with the ending of what it was made into, unless it was that already. */
function nameAs(fileName: string, { mimeType, why }: ImageConversion): string {
  if (!why.type) return fileName;
  return `${fileName.replace(/\.webp$/i, "").slice(0, 250) || "image"}${ENDINGS[mimeType]}`;
}

/** An import ready to store, by the name it's stored by; see {@link ImportFileResult}. */
type ReadyImport = PreparedImport & {
  readonly fileName: string;
  readonly conversion?: ImageConversion;
};

/**
 * Reads, checks and hashes a file, outside the gate: saves go on meanwhile, however slow the file
 * is to read (a network share), and a file that never opens holds up only its import. A picture a
 * site can't use as it is (#2861) is made into one it can, and that is checked as any file is.
 */
async function prepareFile(
  site: SiteStore,
  fileName: string,
  source: ImportSource,
  { kind, signal }: ImportFileOptions,
): Promise<ReadyImport | Exclude<ImportFileResult, { status: "stored" }>> {
  const prepared = await site.writer.ask("prepare", { fileName, source, kind });
  if (prepared.status === "failed") return importFailed();
  if (prepared.status === "prepared") return { ...prepared, fileName };
  if (prepared.status !== "convert") return prepared;
  const { data, to } = prepared;
  const converted = await site.pictures.convert(data, to, signal);
  // The site may have closed, which stops it too.
  const stale = site.staleReason();
  if (stale !== undefined) return { status: "failed", reason: stale };
  if (converted.status === "canceled") return converted;
  if (converted.status === "failed") return { status: "rejected", reason: converted.reason };
  const name = nameAs(fileName, to);
  const made = await site.writer.ask("prepare", {
    fileName: name,
    source: { data: converted.data },
    kind: "image",
  });
  if (made.status === "failed") return importFailed();
  if (made.status === "prepared") {
    const { media } = made;
    if (media.kind === "image" && media.mimeType === to.mimeType && media.width === to.width) {
      return { ...made, fileName: name, conversion: to };
    }
    site.writer.discard(made);
  }
  // Not what was asked for: one is never converted twice.
  return { status: "rejected", reason: "not-converted" };
}

/** Imports a file as Media item `mediaId`'s asset (1.16, R13b). */
export async function importFile(
  site: SiteStore,
  mediaId: string,
  fileName: string,
  source: ImportSource,
  options: ImportFileOptions = {},
): Promise<ImportFileResult> {
  // Asked per file, after the call may have waited, as well as before it (R6, R13b).
  const stale = site.staleReason();
  if (stale !== undefined) return { status: "failed", reason: stale };
  const prepared = await prepareFile(site, fileName, source, options);
  if (prepared.status !== "prepared") return prepared;
  // Then store it alone, the bytes and the asset together: the main process's reads and saves
  // wait at the gate, as promises, and nothing of the import is written on its thread.
  const stored = await site.writerTurn<ImportFileResult | "stored" | "not-stored">(
    async (sitePath, writer) => {
      const outcome = await writer.ask("store", {
        prepared: prepared.token,
        sitePath,
        mediaId,
        originalName: prepared.fileName,
      });
      return outcome.status === "stored" ? "stored" : "not-stored";
    },
    (reason) => {
      site.writer.discard(prepared);
      return { status: "failed", reason };
    },
  );
  if (stored === "not-stored") return importFailed();
  if (stored !== "stored") return stored;
  const { token: _token, status: _status, ...facts } = prepared;
  return { status: "stored", ...facts };
}

/**
 * Stores files' bytes in the open site, all or none, on the storage writer's turn (#664): hashed
 * and written off the main thread, as an import is.
 */
function putBlobs(
  site: SiteStore,
  blobs: readonly NewBlob[],
  asset: BlobAsset | undefined,
  event: string,
): Promise<StoreBlobsResult> {
  return site.writerTurn<StoreBlobsResult>(
    async (sitePath, writer) => {
      // Each file as the protocol has it, and nothing more: a caller's file may carry more (a
      // Download's `url` and `file`, #1989), which the thread's strict schema refuses. Copied to
      // the writer, never moved: the caller may still use the bytes.
      const sent = blobs.map(({ data, mime, hash }) =>
        hash === undefined ? { data, mime } : { data, mime, hash },
      );
      const outcome = await writer.ask("put-blobs", { sitePath, blobs: sent, asset });
      // The session's turn has checked there's a hash for each file (`project-session.ts`).
      if (outcome.status === "put") return { status: "stored", hashes: outcome.hashes };
      log.error(event);
      return { status: "failed", reason: "unknown" };
    },
    (reason) => ({ status: "failed", reason }),
  );
}

/** Stores files' bytes for the site's code, all or none (Download and bundle, 3.9). */
export function storeBlobs(
  site: SiteStore,
  files: readonly { readonly data: Uint8Array; readonly mime: string }[],
): Promise<StoreBlobsResult> {
  if (files.length === 0) return Promise.resolve({ status: "stored", hashes: [] });
  return putBlobs(site, files, undefined, "Webforge could not store a downloaded file");
}

/** Stores a pasted Media item's bytes, unless the site has them (1.25). */
export async function storeCopiedMedia(
  site: SiteStore,
  item: MediaMeta,
  read: () => Uint8Array | undefined,
): Promise<StoreAssetResult | { readonly status: "missing" }> {
  const found = await site.withStore<
    | StoreAssetResult
    | { readonly status: "missing" }
    | { readonly status: "store"; readonly data: Uint8Array; readonly hasAsset: boolean }
  >(
    "shared",
    (store) => {
      const hasAsset = store.readAsset(item.id) !== undefined;
      if (hasAsset && store.hasBlob(item.hash)) {
        return { status: "stored", hash: item.hash };
      }
      // The kept bytes, else the same bytes this site already has under another item.
      const data = read() ?? store.readBlob(item.hash)?.data;
      return data === undefined ? { status: "missing" } : { status: "store", data, hasAsset };
    },
    (reason) => ({ status: "failed", reason }),
  );
  if (found.status !== "store") return found;
  // An item of this site keeps its own asset (it may have been replaced since the copy).
  const asset: BlobAsset | undefined = found.hasAsset
    ? undefined
    : {
        mediaId: item.id,
        width: item.kind === "image" ? item.width : undefined,
        height: item.kind === "image" ? item.height : undefined,
        originalName: item.fileName,
      };
  // Bytes that aren't the item's are refused in the writer's transaction, so its asset never
  // names a file the site doesn't have.
  const stored = await putBlobs(
    site,
    [{ data: found.data, mime: item.mimeType, hash: item.hash }],
    asset,
    "Webforge could not store a pasted file",
  );
  return stored.status === "stored" ? { status: "stored", hash: item.hash } : stored;
}
