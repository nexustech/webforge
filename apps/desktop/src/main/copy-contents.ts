import { closeSync, openSync, readSync, writeSync } from "node:fs";

/** How much is read at a time. */
const CHUNK_BYTES = 8 * 1024 * 1024;

/**
 * Copies the bytes of the file at `from` to a new file at `to`, and nothing else about it, so the
 * copy can be written to. `copyFileSync` takes the file's protection with it (Windows' _Read-only_),
 * and a protected copy can't be replaced later (#2468).
 *
 * Refuses when there's a file at `to`: it could be `from` itself, by another path or a link, and
 * would be emptied before it was read. A copy that fails part-way is the caller's to delete, so give
 * it a temporary name and rename it into place.
 */
export function copyContents(from: string, to: string): void {
  const source = openSync(from, "r");
  try {
    const target = openSync(to, "wx");
    try {
      const chunk = Buffer.allocUnsafe(CHUNK_BYTES);
      for (let read = readSync(source, chunk); read > 0; read = readSync(source, chunk)) {
        for (let written = 0; written < read; ) {
          written += writeSync(target, chunk, written, read - written);
        }
      }
    } finally {
      closeSync(target);
    }
  } finally {
    closeSync(source);
  }
}
