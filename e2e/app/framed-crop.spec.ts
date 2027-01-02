import { deflateSync } from "node:zlib";
import type { Locator, Page } from "@playwright/test";
import type { ImageMeta, MediaId, NodeDoc, SiteDoc } from "@webforge/model";
import { pngChunk, pngHeader, testNode, withPngOrientation } from "@webforge/model/testing";
import type { ProjectStore } from "@webforge/storage";
import { coloursOf, type Point } from "../screen-colour.js";
import { chooseZoom, settledFit } from "./canvas-click.js";
import { styled } from "./canvas-parts.js";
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

type Case = Picture & {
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

type Picture = Pick<ImageMeta, "width" | "height" | "crop" | "focal">;

/** Puts a {@link mapPng} picture in Media, its name also its alt text; `data` is its file. */
function addPicture(
  site: SiteDoc,
  store: ProjectStore,
  name: string,
  { width, height, crop, focal }: Picture,
  data = mapPng(width, height),
): MediaId {
  const id = name as MediaId;
  const fileName = `${name}.png`;
  const mimeType = "image/png";
  const { hash } = store.putAsset({
    mediaId: id,
    data,
    mime: mimeType,
    originalName: fileName,
    width,
    height,
  });
  site.media[id] = {
    ...{ id, hash, name, fileName, kind: "image", mimeType, width, height, alt: name },
    ...(crop === undefined ? {} : { crop }),
    ...(focal === undefined ? {} : { focal }),
  };
  return id;
}

const homeOf = (site: SiteDoc) => {
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  return home.doc;
};

/** Where on the drawn picture its colours are read, as shares of it: clear of a phone's corners. */
const PLACES = [0.2, 0.5, 0.8].flatMap((x) => [0.15, 0.5, 0.85].map((y) => [x, y] as const));

test.describe("in a frame", () => {
  test.use({
    siteFile: {
      name: "Framed crops",
      build: (site, store) => {
        const content = Object.entries(CASES).map(([name, { frame, part: _part, ...picture }]) => {
          const image = { mediaId: addPicture(site, store, name, picture) };
          return testNode("Image", `image-${name}`, { image, frame, width: "small" });
        });
        homeOf(site).content = [testNode("Section", "crops", { content })];
      },
    },
  });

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
        .poll(() =>
          picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0),
        )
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
});

// Shown whole in a box of another shape, a cropped picture had what was cropped away beside it on the
// canvas (#3230), which no style says: each is compared with the site's, pixel by pixel.
test.describe("out of a frame", () => {
  /** A wide strip of a photo, as a wide logo is. */
  const WIDE: Picture = {
    width: 1600,
    height: 1000,
    crop: { x: 0.1, y: 0.2, width: 0.8, height: 0.25 },
    focal: { x: 0.6, y: 0.3 },
  };

  test.use({
    siteFile: {
      name: "Crops",
      build: (site, store) => {
        site.theme = { ...site.theme, shadow: "hard" };
        const logo = { mediaId: addPicture(site, store, "logo", WIDE) };
        // Stored on its side, as a phone stores a photo taken upright: 1000 × 1600 once turned.
        const turned = {
          mediaId: addPicture(
            site,
            store,
            "turned",
            { ...WIDE, width: 1000, height: 1600 },
            withPngOrientation(mapPng(1600, 1000), 6),
          ),
        };
        homeOf(site).content = [
          testNode("Logos", "logos", {
            variant: "grid",
            items: [testNode("Logo", "logos-wide", { image: logo })],
          }),
          testNode("Section", "photos", {
            content: [
              testNode("Image", "photo", {
                image: turned,
                shape: "landscape",
                width: "small",
                rounded: true,
                lookShadow: "large",
                lookTilt: "left",
              }),
              testNode("Image", "screen", {
                image: logo,
                frame: "browser",
                width: "small",
                lookShadow: "large",
              }),
            ],
          }),
        ];
        // As wide as its column, so there's room above and below it; its corners and shadow are its
        // box's.
        const column = (id: string, ...content: NodeDoc[]) =>
          testNode("FooterColumn", id, { content });
        site.layout.footer = [
          testNode("Footer", "footer", {
            variant: "columns",
            text: "",
            links: [],
            columns: [
              column(
                "first",
                testNode("Image", "footer-logo", {
                  image: logo,
                  size: "large",
                  rounded: true,
                  lookShadow: "large",
                  lookTilt: "right",
                }),
                testNode("Spacer", "under"),
              ),
              ...["second", "third", "fourth"].map((id) =>
                column(id, testNode("Spacer", `${id}-space`)),
              ),
            ],
          }),
        ];
      },
    },
  });

  test("a cropped picture is drawn on the canvas as in Preview", async ({ app, page, context }) => {
    await sizeWindow(app, page, { width: 1366, height: 768 });
    const { canvas } = editor(page);
    await expect(canvas.locator("img")).toHaveCount(4);
    // As large as on the site.
    await settledFit(page);
    await chooseZoom(page, "100%");
    const site = await context.newPage();
    await openPreview(site, await previewAddress(app, page));
    const noScrollBar = "* { scrollbar-width: none !important; }";
    for (const side of [canvas, site]) await styled(side.locator("head"), noScrollBar);
    const [width, height] = await canvas
      .locator("html")
      .evaluate((html) => [html.clientWidth, html.clientHeight] as const);
    await site.setViewportSize({ width, height: Math.max(height, 700) });
    const reader = await context.newPage();

    /** `picture` and what's around it, its shadow and its turned corners, on `side`. */
    const shotOf = async (side: Page, picture: Locator) => {
      await picture.evaluate(async (element) => {
        element.scrollIntoView({ block: "center", inline: "center" });
        await element.querySelector("img")?.decode();
      });
      const box = await picture.boundingBox();
      if (box === null) throw new Error("the picture isn't drawn");
      const clip = {
        x: Math.round(box.x) - 16,
        y: Math.round(box.y) - 16,
        width: Math.round(box.width) + 32,
        height: Math.round(box.height) + 32,
      };
      return (await side.screenshot({ clip, animations: "disabled", scale: "css" })).toString(
        "base64",
      );
    };
    /**
     * The share of a picture that is another colour in one shot than in the other. Only where all
     * the pixels around one are too: not the canvas's dashed lines, or an edge a pixel further on.
     */
    const apart = (ours: string, its: string) =>
      reader.evaluate(
        async (shots) => {
          const [here, there] = await Promise.all(
            shots.map(async (shot) => {
              const image = new Image();
              image.src = `data:image/png;base64,${shot}`;
              await image.decode();
              const drawn = new OffscreenCanvas(image.width, image.height).getContext("2d");
              if (drawn === null) throw new Error("The picture can't be read");
              drawn.drawImage(image, 0, 0);
              return drawn.getImageData(0, 0, image.width, image.height);
            }),
          );
          if (here === undefined || there === undefined) throw new Error("no pictures");
          if (Math.abs(here.width - there.width) + Math.abs(here.height - there.height) > 2)
            return `${here.width} × ${here.height}, on the site ${there.width} × ${there.height}`;
          const [across, down] = [
            Math.min(here.width, there.width),
            Math.min(here.height, there.height),
          ];
          // A JPEG's or WebP's colours are a little off.
          const differs = (x: number, y: number) => {
            const [a, b] = [(y * here.width + x) * 4, (y * there.width + x) * 4];
            return [0, 1, 2].some(
              (at) => Math.abs((here.data[a + at] ?? 0) - (there.data[b + at] ?? 0)) > 40,
            );
          };
          const beside = [-1, 0, 1];
          let count = 0;
          for (let y = 1; y < down - 1; y++) {
            for (let x = 1; x < across - 1; x++) {
              if (beside.every((dy) => beside.every((dx) => differs(x + dx, y + dy)))) count++;
            }
          }
          return count / (across * down);
        },
        [ours, its],
      );

    const logos = '.site-image:has(img[alt="logo"])';
    for (const [name, part, at] of [
      ["the logo", ".site-logo", 0],
      ["the turned photo", '.site-image:has(img[alt="turned"])', 0],
      ["the framed logo", logos, 0],
      ["the footer's logo", logos, 1],
    ] as const) {
      const ours = await shotOf(page, canvas.locator(part).nth(at));
      const its = await shotOf(site, site.locator(part).nth(at));
      for (const [where, shot] of [
        ["canvas", ours],
        ["site", its],
      ] as const)
        await test.info().attach(`${name}, ${where}`, {
          body: Buffer.from(shot, "base64"),
          contentType: "image/png",
        });
      const share = await apart(ours, its);
      console.log(name, share);
      expect.soft(share, name).toBeLessThan(0.002);
    }
  });
});
