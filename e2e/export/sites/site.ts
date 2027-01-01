import { join } from "node:path";
import { expect } from "@playwright/test";
import type { NodeDoc, SiteSnapshot, SiteWeights } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import type { TemplateFolder } from "@webforge/templates/node";
import { sampleSite } from "@webforge/test-utils";
import { EXPORTED_SITE_DIR } from "../exported-site.js";

/** A folder of exported pages that a spec opens (`openSite`, `siteUrl` in `export/test.ts`). */
export type SiteFolder = {
  /** Its folder, under {@link EXPORTED_SITE_DIR}. */
  readonly dir: string;
};

/**
 * A fixture site: where the setup exports it and how (#1983). Each is a module of `sites/`, listed
 * in `sites/index.ts`; `export.setup.ts` empties its folder and builds it, and the specs open its
 * pages from the folder.
 */
export type FixtureSite = SiteFolder & {
  /** The setup's title, as the run and `pnpm e2e-durations` name it. */
  readonly title: string;
  /**
   * Exports the site into `dir`, its folder, which the setup has emptied. A build that writes another
   * folder as well (the fixture's themed copy) empties that one itself.
   */
  build(dir: string): Promise<void>;
};

/** The folder of the fixture site named `name` (`blog`, `hero-height`), under the root. */
export function siteDir(name: string): string {
  return join(EXPORTED_SITE_DIR, name);
}

/** Makes a page's elements, each with an id of its own: `prefix` and a number. */
export function nodesOf(prefix: string) {
  let ids = 0;
  return (type: string, props: Readonly<Record<string, unknown>>): NodeDoc =>
    testNode(type, `${prefix}-${++ids}`, props);
}

/**
 * The export pipeline (`template-export.ts`), loaded only when a build runs: the specs import the
 * site modules for their folders, and Linux's exported-site jobs run them in Playwright's container
 * without the setup (`--no-deps`), where nothing should load the pipeline's image encoding or what
 * it brings with it (#1983).
 */
function pipeline() {
  return import("../template-export.js");
}

/**
 * Every component a site is made of, by type, for a page made from all of them. From the pipeline's
 * module: loaded on its own here, the library fails to link in Playwright.
 */
export async function siteComponents() {
  return (await pipeline()).components;
}

/** Those components, and what's said of a text among them (#3026): from the same module. */
export async function answers() {
  const { components, isEvenSection, textDownTo } = await pipeline();
  return { components, isEvenSection, textDownTo };
}

/** Exports `snapshot` into `dir` through the export pipeline, without the app; returns its pages. */
export async function exportThroughPipeline(
  snapshot: SiteSnapshot,
  dir: string,
): Promise<string[]> {
  return (await pipeline()).exportSnapshot(snapshot, dir);
}

/** Exports `snapshot` into `dir` too, and gives what a phone downloads for each page (#2286). */
export async function exportWeighed(snapshot: SiteSnapshot, dir: string): Promise<SiteWeights> {
  return (await pipeline()).exportWeighed(snapshot, dir);
}

/**
 * Exports a site of `pages` into `dir`, with `media`: what's on each, by its file without `.html`,
 * the first the home page. In `language`, or the sample site's.
 */
export async function exportPages(
  pages: Readonly<Record<string, NodeDoc[]>>,
  media: SiteSnapshot["media"],
  dir: string,
  language?: string,
): Promise<void> {
  const sample = sampleSite();
  const [home] = sample.pages;
  if (home === undefined) throw new Error("The fixture site has no home");
  const exported = await exportThroughPipeline(
    {
      ...sample,
      ...(language === undefined ? {} : { language }),
      media,
      documents: [],
      pages: Object.entries(pages).map(([name, content], index) => ({
        ...home,
        ...(index === 0 ? {} : { id: name, path: name, title: name }),
        doc: { root: { props: {} }, content },
      })),
    },
    dir,
  );
  expect(exported).toHaveLength(Object.keys(pages).length);
}

/** Exports a template into `dir`, as a site made from it starts, through the export pipeline. */
export async function exportTemplateThroughPipeline(
  folder: TemplateFolder,
  dir: string,
): Promise<string[]> {
  return (await pipeline()).exportTemplate(folder, dir);
}
