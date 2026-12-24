import { deflateSync } from "node:zlib";
import { pngChunk, pngHeader } from "@webforge/model/testing";

/** A black PNG of `width` × `height`, 1 bit a pixel: tiny on disk, however large decoded. */
export function blackPng(width: number, height: number): Uint8Array {
  const start = pngHeader(width, height);
  // 1-bit greyscale, in place of its 8-bit RGBA.
  start.set([1, 0], 24);
  // Each row: no filter, then its pixels, all 0.
  const rows = new Uint8Array((1 + Math.ceil(width / 8)) * height);
  return Buffer.concat([
    start.subarray(0, 8),
    pngChunk("IHDR", start.subarray(16, 29)),
    pngChunk("IDAT", deflateSync(rows, { level: 9 })),
    pngChunk("IEND"),
  ]);
}
