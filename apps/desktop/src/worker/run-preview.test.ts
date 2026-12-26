import type { SiteSnapshot } from "@webforge/model";
import { pngHeader } from "@webforge/model/testing";
import { createPipeline, type PipelineResources, PREVIEW_STYLESHEET } from "@webforge/pipeline";
import { loadNodeResources } from "@webforge/pipeline/node";
import { siteLibrary } from "@webforge/site-components";
import { sampleSite } from "@webforge/test-utils";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { fontFacesFor } from "@webforge/themes";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { PreviewJob, PreviewOutcome } from "../shared/export-worker-protocol.js";
import { createPreviewBuilds, type PreviewReads } from "./run-preview.js";

// Timeouts (#1052): the first use of the worker's Node resources loads Tailwind, the image codecs
// and the fonts, and a build runs them: seconds alone, several times that on a busy machine. So
// these tests set their own timeouts.

let resources: PipelineResources | undefined;

/** The pipeline's Node resources, loaded once for the file: each load compiles the image codecs. */
async function loadResources(): Promise<PipelineResources> {
  resources ??= await loadNodeResources();
  return resources;
}

beforeAll(async () => {
  await loadResources();
}, scaledTestTimeout(60_000));

afterEach(() => {
  vi.restoreAllMocks();
});

/** The main process's side of a build: no stored bytes, and nobody listening. */
const reads: PreviewReads = {
  readMedia: async () => undefined,
  library: siteLibrary,
  onProgress: () => {},
};

/** A preview of `snapshot`, with the site's font files as the main process sends them (2.2). */
async function job(snapshot: SiteSnapshot): Promise<PreviewJob> {
  const { readFont } = await loadResources();
  const fonts = await Promise.all(
    fontFacesFor(snapshot.theme).map(async (face) => ({
      file: face.file,
      data: (await readFont(face)) ?? new Uint8Array(),
    })),
  );
  return { type: "preview", snapshot, fonts, families: [] };
}

/** The paths a build says changed, and those gone; a failed one fails the test. */
function paths(outcome: PreviewOutcome) {
  if (outcome.type !== "previewed") throw new Error(`The build failed: ${outcome.detail}`);
  return {
    full: outcome.full,
    changed: outcome.changed.map((file) => file.path),
    removed: outcome.removed,
  };
}

describe("createPreviewBuilds (3.2)", () => {
  it(
    "answers with every file first, then only what each change changed",
    async () => {
      const build = createPreviewBuilds(loadResources, { pipeline: createPipeline() });
      const preview = (each: PreviewJob) => build(each, reads);
      const site = sampleSite();

      const first = paths(await preview(await job(site)));
      expect(first).toMatchObject({ full: true, removed: [] });
      expect(first.changed).toEqual(expect.arrayContaining(["index.html", PREVIEW_STYLESHEET]));

      // The same site again: nothing to send.
      expect(paths(await preview(await job(site)))).toEqual({
        full: false,
        changed: [],
        removed: [],
      });

      // A colour of the theme: the stylesheet alone, swapped in place in the browser.
      const recoloured: SiteSnapshot = {
        ...site,
        theme: {
          ...site.theme,
          colors: { ...site.theme.colors, primary: { l: 0.4, c: 0.2, h: 20 } },
        },
      };
      expect(paths(await preview(await job(recoloured)))).toEqual({
        full: false,
        changed: [PREVIEW_STYLESHEET],
        removed: [],
      });

      // A word on the home page: that page alone.
      const edited: SiteSnapshot = {
        ...recoloured,
        pages: recoloured.pages.map((page, at) =>
          at === 0
            ? {
                ...page,
                doc: JSON.parse(JSON.stringify(page.doc).replace("Our bakery", "Our shop")),
              }
            : page,
        ),
      };
      expect(paths(await preview(await job(edited)))).toEqual({
        full: false,
        changed: ["index.html"],
        removed: [],
      });

      // A page gone: its file is gone too.
      const fewer: SiteSnapshot = { ...edited, pages: edited.pages.slice(0, 1) };
      expect(paths(await preview(await job(fewer))).removed.length).toBeGreaterThan(0);
    },
    scaledTestTimeout(120_000),
  );

  it(
    "tells that the build is moving, at most once a second, unless asked for every step (#2842)",
    async () => {
      // Without its photo and by one pipeline: a stage tells of itself whatever it has to do.
      const each = await job({ ...sampleSite(), media: [] });
      const pipeline = createPipeline();
      const stagesOf = async (now: () => number, built: PreviewJob = each) => {
        vi.spyOn(performance, "now").mockImplementation(now);
        const stages: string[] = [];
        await createPreviewBuilds(loadResources, { pipeline })(built, {
          ...reads,
          onProgress: ({ stage }) => stages.push(stage),
        });
        return stages;
      };

      let clock = 0;
      const slow = await stagesOf(() => (clock += 2_000));
      expect([...new Set(slow)]).toEqual(["images", "pages", "styles", "fonts"]);
      expect(await stagesOf(() => 0)).toEqual(["images"]);
      // A person is shown a saved page's build: every step, however quickly it comes (#2909).
      const every = await stagesOf(() => 0, { ...each, everyStep: true });
      expect([...new Set(every)]).toEqual(["images", "pages", "styles", "fonts"]);
      expect(every.filter((stage) => stage === "pages").length).toBeGreaterThan(1);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "fails with a code, never the site's content",
    async () => {
      const build = createPreviewBuilds(loadResources, { pipeline: createPipeline() });
      const preview = (each: PreviewJob) => build(each, reads);
      // No font files sent: the build can't write the site's fonts.
      const site = sampleSite();

      expect(await preview({ type: "preview", snapshot: site, fonts: [], families: [] })).toEqual({
        type: "preview-failed",
        detail: "missing-font",
      });
    },
    scaledTestTimeout(60_000),
  );

  it(
    "names the image or page to fix (#2859)",
    async () => {
      const build = createPreviewBuilds(loadResources, { pipeline: createPipeline() });
      const site = sampleSite();
      const tall = {
        ...site,
        media: site.media.map((item) =>
          item.id === "hero-photo"
            ? { ...item, mimeType: "image/png" as const, data: pngHeader(640, 20_000, 29) }
            : item,
        ),
      };
      expect(await build(await job(tall), reads)).toEqual({
        type: "preview-failed",
        detail: "image-too-tall",
        problem: { code: "image-too-tall", image: "hero-photo" },
      });

      const reserved = {
        ...site,
        pages: site.pages.map((page) =>
          page.path === "about" ? { ...page, path: "con", title: "Contact" } : page,
        ),
      };
      expect(await build(await job(reserved), reads)).toEqual({
        type: "preview-failed",
        detail: "reserved-name",
        problem: { code: "reserved-name", page: "Contact" },
      });
    },
    scaledTestTimeout(60_000),
  );
});
