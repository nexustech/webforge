import type { CodecModules, PipelineResources } from "@webforge/pipeline";
import { type CatalogueFont, FONT_CATALOGUE, type FontFace } from "@webforge/themes";
import { describe, expect, it, vi } from "vitest";
import { fontsOf, resourcesFor } from "./build-resources.js";

const [catalogued] = FONT_CATALOGUE;
if (catalogued === undefined) throw new Error("The font catalogue is empty");

/** A family downloaded on this computer, which the worker's catalogue doesn't have (2.2). */
const downloaded: CatalogueFont = { ...catalogued, id: "comic-neue", family: "Comic Neue" };

/** The worker's own resources: a font file of its own, which a job's build never reads. */
const own: PipelineResources = {
  stylesheets: { "tailwindcss/theme.css": "@theme {}" },
  daisyui: "daisyui",
  daisyuiTheme: "daisyui/theme",
  codecs: {} as CodecModules,
  readFont: async () => new Uint8Array([0]),
};

const bytes = new Uint8Array([1, 2, 3]);
const job = {
  fonts: [{ file: "comic-neue-latin-400-normal.woff2", data: bytes }],
  families: [downloaded],
};

/** A face of the downloaded family, in `file`. */
const face = (file: string): FontFace => ({
  family: "Comic Neue",
  package: "@fontsource/comic-neue",
  file,
  style: "normal",
  weight: 400,
  unicodeRange: "U+0000-00FF",
  bytes: 3,
  sha256: "0".repeat(64),
});

describe("fontsOf (2.2)", () => {
  it("is the catalogue's families, then the job's downloaded ones", () => {
    expect(fontsOf(job)).toEqual([...FONT_CATALOGUE, downloaded]);
    expect(fontsOf({ families: [] })).toEqual(FONT_CATALOGUE);
  });
});

describe("resourcesFor", () => {
  it("keeps the worker's own resources, with the job's fonts and the site's bytes", async () => {
    const readMedia = vi.fn(async () => ({ data: new Uint8Array([7]), mime: "image/png" }));

    const resources = await resourcesFor(job, async () => own, readMedia);

    expect(resources).toMatchObject({
      stylesheets: own.stylesheets,
      daisyui: own.daisyui,
      daisyuiTheme: own.daisyuiTheme,
      codecs: own.codecs,
      fonts: [...FONT_CATALOGUE, downloaded],
    });
    // The site's stored bytes, as the main process reads them (R15).
    expect(resources.readMedia).toBe(readMedia);
  });

  it("reads a font file the job sent, and none it didn't", async () => {
    const resources = await resourcesFor(job, async () => own, vi.fn());

    expect(await resources.readFont(face("comic-neue-latin-400-normal.woff2"))).toBe(bytes);
    // Not the worker's own file: the main process sends every file the site uses.
    expect(await resources.readFont(face("comic-neue-latin-700-normal.woff2"))).toBeUndefined();
  });
});
