import { blackPng, heroPhoto } from "@webforge/test-utils";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { beforeAll, describe, expect, it } from "vitest";
import { decodeOriginal, makeThumbnail, UndecodableImageError } from "./images.js";
import { loadNodeResources } from "./node-resources.js";
import type { CodecModules } from "./resources.js";

// Timeouts (#1052): these tests load the pipeline's Node resources (Tailwind, the image codecs, the
// fonts) and build sites with them, which takes seconds alone and several times that on a busy
// machine. Each sets its own timeout, scaled to the run (ADR 0014).

let codecs: CodecModules;

beforeAll(async () => {
  codecs = (await loadNodeResources()).codecs;
}, scaledTestTimeout(60_000));

// The decode limit on Media from a site file (security review S12, #651): an image claiming more
// than 50 megapixels is refused before it is decoded, as import refuses it. From the review's
// `files-2`.

describe("the decode limit on Media from a site file (S12)", () => {
  it(
    "refuses to decode an image over 50 megapixels (as import does)",
    async () => {
      // 8000 x 7000 = 56 megapixels: over the import limit, ~224 MB of RGBA once decoded.
      const bomb = blackPng(8000, 7000);
      expect(bomb.byteLength).toBeLessThan(100_000);
      await expect(makeThumbnail(bomb, "image/png", codecs)).rejects.toThrow(UndecodableImageError);
    },
    scaledTestTimeout(120_000),
  );

  it("refuses an image that isn't the type it's stored as, or has no readable size", async () => {
    const png = blackPng(2, 2);
    await expect(decodeOriginal(png, "image/jpeg")).rejects.toThrow(UndecodableImageError);
    await expect(decodeOriginal(png.subarray(0, 12), "image/png")).rejects.toThrow(
      UndecodableImageError,
    );
  });

  it("still makes a thumbnail of an image within the limit", async () => {
    const thumbnail = await makeThumbnail(heroPhoto(), "image/jpeg", codecs);
    // A WebP: RIFF.
    expect([...thumbnail.subarray(0, 4)]).toEqual([0x52, 0x49, 0x46, 0x46]);
  });
});
