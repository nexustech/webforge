import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { siteWeightsSchema } from "@webforge/model";
import { type ServedSite, serveSite } from "./served-site.js";
import { PAGE_WEIGHT_SITE, WEIGHTS_FILE } from "./sites/page-weight.js";
import { expect, test } from "./test.js";

// What Site Check's *Page size on a phone* works out for a page from its files (#2286), against what
// a browser the size of its phone loads by the page's end, file for file: the sizes are only worth
// showing while the two agree.

let served: ServedSite;

test.beforeAll(async () => {
  served = await serveSite(PAGE_WEIGHT_SITE.dir);
});

test.afterAll(async () => {
  await served.close();
});

// The phone the sizes are for (`PHONE`, packages/pipeline/src/page-weight.ts).
test.use({ viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75 });

/** What a host sends for `file`: text gzipped, all else as it is. */
function sentBytes(file: string): number {
  const data = readFileSync(join(PAGE_WEIGHT_SITE.dir, file));
  return /\.(?:html|css|js)$/.test(file) ? gzipSync(data).byteLength : data.byteLength;
}

/** The pictures each page loads: none of the one hidden on phones. */
const PICTURES = {
  index: ["photo-0", "photo-1", "photo-2", "wide"],
  accent: [],
} as const;

for (const path of ["index", "accent"] as const) {
  test(`a phone downloads what Site Check says for ${path}, its pictures and fonts included`, async ({
    page,
  }) => {
    const { pages } = siteWeightsSchema.parse(
      JSON.parse(readFileSync(join(PAGE_WEIGHT_SITE.dir, WEIGHTS_FILE), "utf8")),
    );
    const weight = pages.find((each) => each.path === path);
    const loaded = new Set<string>();
    page.on("response", (response) => {
      const url = new URL(response.url());
      // A browser asks for an icon by itself, which no page does.
      if (url.origin === served.origin && !url.pathname.includes("icon")) {
        loaded.add(url.pathname.slice(1));
      }
    });

    await page.goto(`${served.origin}/${path}.html`);
    for (const image of await page.locator("main img:visible").all()) {
      await image.scrollIntoViewIfNeeded();
      await expect
        .poll(() => image.evaluate((each: HTMLImageElement) => each.complete && each.naturalWidth))
        .toBeGreaterThan(0);
    }
    await page.evaluate(() => document.fonts.ready);
    await page.waitForLoadState("networkidle");

    const files = [...loaded].sort();
    const bytesOf = (some: readonly string[]) =>
      some.reduce((sum, file) => sum + sentBytes(file), 0);
    const fonts = files.filter((file) => file.startsWith("assets/fonts/"));
    const pictures = files.filter((file) => file.startsWith("assets/img/"));
    // The files a browser picks, which the sizes rest on, in the run's own output.
    test.info().annotations.push({ type: "loaded", description: pictures.join(", ") });
    console.log(
      `${test.info().project.name} loads for ${path}: ${pictures.join(", ") || "no image"}`,
    );
    expect(pictures.map((file) => /img\/(.+?)-\d+\./.exec(file)?.[1])).toEqual(PICTURES[path]);
    expect(
      weight?.fonts.reduce((sum, { bytes }) => sum + bytes, 0),
      `${fonts.join("\n")}\n${JSON.stringify(weight?.fonts)}`,
    ).toBe(bytesOf(fonts));
    expect(weight?.total, files.join("\n")).toBe(bytesOf(files));
  });
}
