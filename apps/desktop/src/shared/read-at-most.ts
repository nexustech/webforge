/** How much of a file is read at a time. */
const CHUNK_BYTES = 1024 * 1024;

/** An open file, as far as {@link readAtMost} reads it (Node's `FileHandle`). */
type Readable = {
  read(
    into: Uint8Array,
    offset: number,
    length: number,
    position: null,
  ): Promise<{ readonly bytesRead: number }>;
};

/**
 * The bytes of the open file `handle`, read to its end, or `undefined` once there are more than
 * `maxBytes`: a file that grows after its size was checked is never read whole. For main and the
 * storage worker, which read what a person picked.
 */
export async function readAtMost(
  handle: Readable,
  maxBytes: number,
): Promise<Uint8Array | undefined> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const chunk = new Uint8Array(Math.min(CHUNK_BYTES, maxBytes + 1 - total));
    const { bytesRead } = await handle.read(chunk, 0, chunk.length, null);
    if (bytesRead === 0) break;
    total += bytesRead;
    if (total > maxBytes) return undefined;
    chunks.push(chunk.subarray(0, bytesRead));
  }
  return Buffer.concat(chunks, total);
}
