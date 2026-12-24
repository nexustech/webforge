import { deflateSync } from "node:zlib";
import { pngChunk, pngHeader } from "@webforge/model/testing";

/** A black PNG of `width` × `height`, 1 bit a pixel: tiny on disk, however large decoded. */
export function blackPng(width: number, height: number): Uint8Array {
  // Its header chunk's size is as `pngHeader` writes it; 1-bit greyscale in place of its RGBA.
  const header = pngHeader(width, height).slice(16, 29);
  header.set([1, 0], 8);
  // Each row: no filter, then its pixels, all 0.
  const rows = new Uint8Array((1 + Math.ceil(width / 8)) * height);
  return Buffer.concat([
    pngHeader(width, height).subarray(0, 8),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(rows, { level: 9 })),
    pngChunk("IEND"),
  ]);
}
