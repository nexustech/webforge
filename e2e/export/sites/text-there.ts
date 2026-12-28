import { readFileSync, writeFileSync } from "node:fs";
import { sampleSite } from "@webforge/test-utils";
import type { Said } from "../text-there-pages.js";
import { answers, exportThroughPipeline, type FixtureSite, siteDir } from "./site.js";

/**
 * Every text on every ground, in `theme` (#3026), and beside the page what the answer the Edit panel
 * and Site Check measure by says of each: the setup writes both, as the library loads only there.
 */
const textThereSite = (theme: string): FixtureSite & { readonly said: () => readonly Said[] } => {
  const dir = siteDir(`text-there-${theme}`);
  const file = `${dir}/said.json`;
  return {
    title: `export every text on every ground, with what's said of it, in ${theme} (#3026)`,
    dir,
    said: () => JSON.parse(readFileSync(file, "utf8")) as readonly Said[],
    async build(into) {
      const { saidOf, wordsOnEveryGround } = await import("../text-there-pages.js");
      const { themeNamed } = await import("../box-text-pages.js");
      const sample = sampleSite();
      const [home] = sample.pages;
      if (home === undefined) throw new Error("The fixture site has no pages");
      const library = await answers();
      const { content, layout } = wordsOnEveryGround(library, sample.layout);
      const site = { ...sample, theme: themeNamed(theme), layout };
      await exportThroughPipeline(
        {
          ...site,
          // The pictures are gone from Media: none is encoded, and none is measured on.
          media: [],
          documents: [],
          formService: { kind: "formspree", formId: "xyzAbc12" },
          pages: [{ ...home, doc: { root: { props: {} }, content } }],
        },
        into,
      );
      writeFileSync(file, JSON.stringify(saidOf(library, site, content)));
    },
  };
};

/** Striped with flat cards, striped with raised ones, and neither with flat and outlined ones. */
export const TEXT_THERE_SITES = ["studio", "workshop", "darkroom", "atelier"].map(textThereSite);
