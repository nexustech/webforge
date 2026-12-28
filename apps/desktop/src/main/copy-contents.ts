import { closeSync, openSync, readSync, writeSync } from "node:fs";

/** How much is read at a time. */
const CHUNK_BYTES = 8 * 1024 * 1024;

/**
 * Copies the bytes of the file at `from` to `to`, over any file there, and nothing else about it:
 * the copy is a new file, which can be written to. `copyFileSync` takes the file's protection with
 * it (Windows' _Read-only_), and a protected copy can't be replaced later (#2468).
 */
export function copyContents(from: string, to: string): void {
  const source = openSync(from, "r");
  try {
    const target = openSync(to, "w");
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
