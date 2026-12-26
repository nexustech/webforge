/**
 * `data` in pieces of `size` bytes, each a view of it: a large file sent whole tells nobody how far
 * it has got, so one sent slowly looks stopped (#2850). None for an empty file.
 */
export function* inPieces(data: Uint8Array, size: number): Generator<Uint8Array, void, undefined> {
  for (let at = 0; at < data.byteLength; at += size) yield data.subarray(at, at + size);
}
