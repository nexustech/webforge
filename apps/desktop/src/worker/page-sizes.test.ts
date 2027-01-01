import { ownDrawingKey, type SiteSnapshot } from "@webforge/model";
import { testComponent, testNode } from "@webforge/model/testing";
import { createPipeline, type PipelineResources } from "@webforge/pipeline";
import { loadNodeResources } from "@webforge/pipeline/node";
import { siteLibrary } from "@webforge/site-components";
import { sampleSite } from "@webforge/test-utils";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { fontFacesFor } from "@webforge/themes";
import { beforeAll, describe, expect, it } from "vitest";
import { componentsToBuild } from "../shared/component-list.js";
import type { PageSizesJob } from "../shared/export-worker-protocol.js";
import { measured } from "./measured.js";
import { runPageSizes } from "./page-sizes.js";

// Timeouts (#1052): a build loads Tailwind, the image codecs and the fonts, seconds alone.

let resources: PipelineResources | undefined;
async function loadResources(): Promise<PipelineResources> {
  resources ??= await loadNodeResources();
  return resources;
}
beforeAll(async () => {
  await loadResources();
}, scaledTestTimeout(60_000));

/** A check of `snapshot`, without its photo: the sizes of pictures are the pipeline's tests'. */
async function job(snapshot: SiteSnapshot): Promise<PageSizesJob> {
  const { readFont } = await loadResources();
  const fonts = await Promise.all(
    fontFacesFor(snapshot.theme).map(async (face) => ({
      file: face.file,
      data: (await readFont(face)) ?? new Uint8Array(),
    })),
  );
  return { type: "page-sizes", snapshot: { ...snapshot, media: [] }, fonts, families: [] };
}

const channel = (signal = new AbortController().signal) => ({
  readMedia: async () => undefined,
  signal,
  pipeline: createPipeline(),
  library: siteLibrary,
});

describe("runPageSizes (#2286)", () => {
  it(
    "weighs each page of the site, telling its progress",
    async () => {
      const stages: string[] = [];
      const outcome = await runPageSizes(await job(sampleSite()), loadResources, {
        ...channel(),
        onProgress: ({ stage }) => stages.push(stage),
      });
      if (outcome.type !== "measured") throw new Error(outcome.type);
      expect(outcome.sizes.pages.map(({ path }) => path)).toContain("about");
      for (const page of outcome.sizes.pages) expect(page.total).toBeGreaterThan(0);
      expect(stages).toContain("pages");
      expect(stages).not.toContain("writing");
    },
    scaledTestTimeout(60_000),
  );

  it(
    "measures the site's own components, and says when their code kept some out (C5)",
    async () => {
      const card = testComponent("pricecard0000000");
      // As a snapshot has it: its source goes to main apart.
      const { id, type, contract, descriptor } = card;
      const site = sampleSite();
      const [home, ...others] = site.pages;
      if (home === undefined) throw new Error("no home page");
      const content = [...home.doc.content, testNode(card.type, "card")];
      const sizesWith = async (drawing: { html: string } | { problem: "untrusted" }) => {
        const snapshot: SiteSnapshot = {
          ...site,
          pages: [{ ...home, doc: { ...home.doc, content } }, ...others],
          components: { [id]: { id, type, contract, descriptor } },
          drawings: { [ownDrawingKey(card, {})]: drawing },
        };
        const outcome = await runPageSizes(await job(snapshot), loadResources, {
          ...channel(),
          library: componentsToBuild(snapshot),
        });
        if (outcome.type !== "measured") throw new Error(JSON.stringify(outcome));
        return outcome.sizes;
      };
      // Words that differ: a host sends the same ones over and over as next to nothing.
      const words = Array.from({ length: 6_000 }, (_, at) => ((at * 7_919) % 1e6).toString(36));
      const drawn = await sizesWith({ html: `<p>${words.join(" ")}</p>` });
      const left = await sizesWith({ problem: "untrusted" });
      const homeIn = ({ pages }: typeof drawn) =>
        pages.find(({ path }) => path === home.path)?.total ?? 0;
      expect(homeIn(drawn) - homeIn(left)).toBeGreaterThan(10_000);
      expect(drawn.leftOut.untrusted).toBe(false);
      expect(left.leftOut.untrusted).toBe(true);
    },
    scaledTestTimeout(60_000),
  );

  it("stops when it's cancelled, and fails by code when the site can't be built", async () => {
    const check = await job(sampleSite());
    await expect(runPageSizes(check, loadResources, channel(AbortSignal.abort()))).resolves.toEqual(
      { type: "cancelled" },
    );
    await expect(
      runPageSizes(check, () => Promise.reject(new Error("secret path")), channel()),
    ).resolves.toEqual({ type: "failed", code: "build-failed", detail: "unexpected" });
  });
});

describe("measured (#2286)", () => {
  it("gives nothing, rather than fail the export, when the pages can't be weighed", () => {
    const broken = { files: undefined } as unknown as Parameters<typeof measured>[0];
    expect(measured(broken, sampleSite())).toEqual({});
  });
});
