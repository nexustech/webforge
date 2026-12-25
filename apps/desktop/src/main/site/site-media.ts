import { FILE_MIME_TYPES, IMAGE_MIME_TYPES, type MediaMeta } from "@webforge/model";
import type { BlobAsset, NewBlob, StoredBlob } from "@webforge/storage";
import type { StaleReason } from "../../shared/ipc/project.js";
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
