import { deflateSync } from "node:zlib";
import type { Locator } from "@playwright/test";
import type { ImageMeta, MediaId, NodeDoc } from "@webforge/model";
import { pngChunk, pngHeader, testNode } from "@webforge/model/testing";
import { coloursOf, type Point } from "../screen-colour.js";
import { editor } from "./editor.js";
import { sizeWindow } from "./fits.js";
import { openPreview, previewAddress } from "./sites.js";
import { expect, test } from "./test.js";

// A cropped picture in a frame (#1636) shows the same part on the canvas, which has the uncut
// original, as on the site, whose file is cut to the crop: read from the pixels drawn, as a
// position alone doesn't say how much shows.

/** A picture whose colour says where on it a point is: red from left to right, green downwards. */
function mapPng(width: number, height: number): Uint8Array {
  const start = pngHeader(width, height);
  const rows = Buffer.alloc((1 + width * 4) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (1 + width * 4) + 1;
    for (let x = 0; x < width; x++) {
      rows.set([(x / width) * 255, (y / height) * 255, 0, 255], row + x * 4);
    }
  }
  return Buffer.concat([
    start.subarray(0, 8),
    pngChunk("IHDR", start.subarray(16, 29)),
    pngChunk("IDAT", deflateSync(rows, { level: 1 })),
    pngChunk("IEND"),
  ]);
}

type Case = Pick<ImageMeta, "width" | "height" | "crop" | "focal"> & {
  readonly frame: "browser" | "phone";
  /** The part the site shows, in the original's pixels: x, y, width, height. */
  readonly part: readonly [number, number, number, number];
};

const CASES: Readonly<Record<string, Case>> = {
  // A phone's screenshot cropped square, as its owner might: a strip of the crop, not the screen.
  square: {
    width: 1170,
    height: 2532,
    crop: { x: 0, y: 681 / 2532, width: 1, height: 1170 / 2532 },
    frame: "phone",
    part: [315, 681, 540, 1170],
  },
  upright: {
    width: 2000,
    height: 1000,
    crop: { x: 0.3125, y: 0, width: 0.375, height: 1 },
    frame: "browser",
    part: [625, 0, 750, 750],
  },
  focal: {
    width: 2000,
    height: 1000,
    crop: { x: 0, y: 0, width: 0.5, height: 1 },
    focal: { x: 0.4, y: 0.5 },
    frame: "phone",
    part: [431, 0, 462, 1000],
  },
};

test.use({
  siteFile: {
    name: "Framed crops",
    build: (site, store) => {
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("no home page");
      const images: NodeDoc[] = [];
      for (const [name, { frame, part: _part, ...picture }] of Object.entries(CASES)) {
        const id = name as MediaId;
        const { width, height } = picture;
        const { hash } = store.putAsset({
          mediaId: id,
          data: mapPng(width, height),
          mime: "image/png",
          originalName: `${name}.png`,
          width,
          height,
        });
        site.media[id] = {
          id,
          hash,
          name,
          fileName: `${name}.png`,
          kind: "image",
          mimeType: "image/png",
          alt: name,
          ...picture,
        };
        images.push(
          testNode("Image", `image-${name}`, { image: { mediaId: id }, frame, width: "small" }),
        );
      }
      home.doc.content = [testNode("Section", "crops", { content: images })];
    },
  },
});

/** Where on the drawn picture its colours are read, as shares of it: clear of a phone's corners. */
const PLACES = [0.2, 0.5, 0.8].flatMap((x) => [0.15, 0.5, 0.85].map((y) => [x, y] as const));

test("a cropped picture in a frame shows the same part on the canvas as in Preview", async ({
  app,
  page,
  context,
}) => {
  await sizeWindow(app, page, { width: 1366, height: 768 });
  const { canvas } = editor(page);
  await expect(canvas.locator(".site-image img")).toHaveCount(3);
  const site = await context.newPage();
  await openPreview(site, await previewAddress(app, page));
  const reader = await context.newPage();

  /** The part of the original at each of PLACES on `picture` as drawn, in thousandths of it. */
  const seen = async (picture: Locator) => {
    await picture.scrollIntoViewIfNeeded();
    await expect
      .poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
      .toBe(true);
    const shot = await picture.screenshot({ animations: "disabled" });
    await reader.setContent(`<img src="data:image/png;base64,${shot.toString("base64")}">`);
    const image = reader.locator("img");
    const { width, height } = await image.evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      return { width: img.naturalWidth, height: img.naturalHeight };
    });
    const points = PLACES.map(([x, y]): Point => [x * width, y * height]);
    return (await image.evaluate(coloursOf, points)).map(([red, green]) => [
      red / 255,
      green / 255,
    ]);
  };

  for (const [name, { width, height, part }] of Object.entries(CASES)) {
    const [x, y, across, down] = part;
    const drawn = {
      canvas: await seen(canvas.getByRole("img", { name, exact: true })),
      preview: await seen(site.getByRole("img", { name, exact: true })),
    };
    for (const [place, [left, top]] of PLACES.entries()) {
      for (const [where, parts] of Object.entries(drawn)) {
        const [red = -1, green = -1] = parts[place] ?? [];
        const at = `${name}, ${where}, ${left} across and ${top} down`;
        // Two hundredths: a JPEG's or WebP's colours are a little off, and a pixel is rounded.
        expect.soft(Math.abs(red - (x + left * across) / width), at).toBeLessThan(0.02);
        expect.soft(Math.abs(green - (y + top * down) / height), at).toBeLessThan(0.02);
      }
    }
  }
});
