import { basename } from "node:path";
import { readRings } from "./ring-reader.js";
import { GROUND_SITES, MARKS_SITES } from "./sites/box-text.js";
import { expect, openSite, test } from "./test.js";

const PAGES = [
  ...GROUND_SITES.map((site) => ({ site, paths: site.pages })),
  ...MARKS_SITES.map((site) => ({ site, paths: ["index.html"] })),
];

for (const { site, paths } of PAGES) {
  for (const path of paths) {
    test(`shows what the keyboard is on, whatever is behind it, in ${basename(site.dir)}/${path} (#3087)`, async ({
      page,
    }) => {
      await openSite(page, site, path);
      const rings = await readRings(page);
      console.log(path, JSON.stringify(rings.read));
      expect(rings.failures).toEqual([]);
    });
  }
}
