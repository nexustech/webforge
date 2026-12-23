import { createHash } from "node:crypto";

// The SHA-256 in hex, written once for the Node side (#2746): how blobs are named, so the
// pipeline's image keys, the code trust record (#2637), main's and the worker's files and the
// tools take it from here. At @webforge/storage/hash, with `node:crypto` its only import, so none
// of them loads the store's SQLite. Tests compute their own, to pin a name independently.

/** The SHA-256 of `data`, in lower-case hex: as blobs are named. */
export const sha256 = (data: string | Uint8Array): string =>
  createHash("sha256").update(data).digest("hex");
