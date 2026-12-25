/**
 * The buffer of `data`, to move it to another thread rather than copy it; none for bytes that share
 * theirs with others, which would lose it too.
 */
export function ownBuffer(data: Uint8Array): ArrayBuffer[] {
  return data.byteOffset === 0 &&
    data.byteLength === data.buffer.byteLength &&
    data.buffer instanceof ArrayBuffer
    ? [data.buffer]
    : [];
}
