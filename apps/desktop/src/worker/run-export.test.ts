import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SiteSnapshot } from "@webforge/model";
import { pngHeader } from "@webforge/model/testing";
import { createPipeline, type PipelineResources } from "@webforge/pipeline";
import { loadNodeResources } from "@webforge/pipeline/node";
import { siteLibrary } from "@webforge/site-components";
import { sampleSite } from "@webforge/test-utils";
import { scaledTestTimeout, tempDirFactory } from "@webforge/test-utils/vitest";
import { fontFacesFor } from "@webforge/themes";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ExportJob } from "../shared/export-worker-protocol.js";
import { type ExportChannel, runExport } from "./run-export.js";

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

const tempDir = tempDirFactory("webforge-run-export-");

/** The main process's side of an export: no stored bytes, and a signal it may abort. */
function channel(signal = new AbortController().signal): ExportChannel {
  return {
    readMedia: async () => undefined,
    signal,
    pipeline: createPipeline(),
    library: siteLibrary,
  };
}

/** An export of `snapshot`, with the site's font files as the main process sends them (2.2). */
async function job(snapshot: SiteSnapshot, destination: string): Promise<ExportJob> {
  const { readFont } = await loadResources();
  const fonts = await Promise.all(
    fontFacesFor(snapshot.theme).map(async (face) => ({
      file: face.file,
      data: (await readFont(face)) ?? new Uint8Array(),
    })),
  );
  return {
    type: "export",
    snapshot,
    destination,
    format: "folder",
    output: { minify: false, developerFiles: false },
    fonts,
    families: [],
  };
}

describe("runExport", () => {
  it(
    "tells its progress through the build, then the writing (3.1)",
    async () => {
      const destination = join(tempDir(), "site");
      const stages: string[] = [];

      await runExport(await job(sampleSite(), destination), loadResources, {
        ...channel(),
        onProgress: (progress) => stages.push(progress.stage),
      });

      expect(stages.slice(-3)).toEqual(["styles", "fonts", "writing"]);
      expect(stages).toContain("images");
      expect(stages).toContain("pages");
    },
    scaledTestTimeout(60_000),
  );

  // Both without its photo and by one pipeline: only the writing matters here.
  const pipeline = createPipeline();
  it.each(["folder", "zip"] as const)(
    "tells that it's moving as a %s is written, and the stage once (#2842, #2850)",
    async (format) => {
      const told: string[] = [];

      const outcome = await runExport(
        { ...(await job({ ...sampleSite(), media: [] }, join(tempDir(), "site"))), format },
        loadResources,
        {
          ...channel(),
          pipeline,
          onProgress: ({ stage }) => told.push(stage),
          movedOn: () => told.push("moved on"),
        },
      );

      const files = outcome.type === "exported" ? outcome.files : Number.POSITIVE_INFINITY;
      const writing = told.slice(told.indexOf("writing") + 1);
      expect(writing.length).toBeGreaterThan(files);
      expect(new Set(writing)).toEqual(new Set(["moved on"]));
    },
    scaledTestTimeout(60_000),
  );

  it(
    "builds the site and writes it to the destination",
    async () => {
      const destination = join(tempDir(), "site");

      const outcome = await runExport(
        await job(sampleSite(), destination),
        loadResources,
        channel(),
      );

      expect(outcome).toMatchObject({
        type: "exported",
        pages: 3,
        // With robots.txt (3.5).
        files: 17,
        // The sample's second Newsletter has no form address, on purpose (3.7).
        warnings: [{ code: "form-unset", page: "about", detail: "noAddress" }],
        warningCount: 1,
        // What a phone downloads for each page (#2286), for its report and Site Check.
        sizes: { leftOut: { untrusted: false, other: false } },
      });
      expect(outcome.type === "exported" && outcome.sizes?.pages).toHaveLength(3);
      expect(readFileSync(join(destination, "about.html"), "utf8")).toContain(
        "A family bakery since 1998.",
      );
    },
    scaledTestTimeout(60_000),
  );

  it(
    "writes a ZIP file, minified and with developer files, as the person chose (3.3)",
    async () => {
      const destination = join(tempDir(), "my-site.zip");

      const outcome = await runExport(
        {
          ...(await job(sampleSite(), destination)),
          format: "zip",
          output: { minify: true, developerFiles: true },
        },
        loadResources,
        channel(),
      );

      expect(outcome).toMatchObject({ type: "exported", pages: 3 });
      const zip = readFileSync(destination);
      // A ZIP: its local file header's signature, and the names it holds (stored as they are).
      expect(zip.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
      expect(zip.includes("developer/README.md")).toBe(true);
      expect(zip.includes("index.html")).toBe(true);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "passes the build's warnings on for the report, page by page (3.3)",
    async () => {
      const site = sampleSite();
      const [home, ...rest] = site.pages;
      if (home === undefined) throw new Error("The sample site has no pages");
      const withBrokenLink = {
        ...site,
        pages: [
          {
            ...home,
            doc: {
              ...home.doc,
              content: [
                ...home.doc.content,
                {
                  type: "Hero",
                  props: { id: "gone", title: "Hi", buttonLabel: "Go", buttonLink: "old-page" },
                },
              ],
            },
          },
          ...rest,
        ],
      };

      const outcome = await runExport(
        await job(withBrokenLink, join(tempDir(), "site")),
        loadResources,
        channel(),
      );

      expect(outcome).toMatchObject({
        type: "exported",
        warnings: [
          { code: "broken-link", page: "index", detail: "old-page" },
          { code: "form-unset", page: "about", detail: "noAddress" },
        ],
        warningCount: 2,
      });
    },
    scaledTestTimeout(60_000),
  );

  it("reports a build failure by code without writing anything", async () => {
    const destination = join(tempDir(), "site");
    // No pages: not a site the build can make.
    const broken = { ...sampleSite(), pages: [], media: [] };

    const outcome = await runExport(await job(broken, destination), loadResources, channel());

    expect(outcome).toEqual({ type: "failed", code: "build-failed", detail: "invalid-site" });
    expect(existsSync(destination)).toBe(false);
  });

  it("exports a site with an element of a component the list lacks, left out on its pages (#2158)", async () => {
    const destination = join(tempDir(), "site");
    const site = sampleSite();
    const withUnknown = {
      ...site,
      pages: [{ ...site.pages[1], path: "index" } as (typeof site.pages)[number]],
      media: [],
      layout: { header: [{ type: "NoSuchComponent", props: { id: "c" } }], footer: [] },
    };

    const outcome = await runExport(await job(withUnknown, destination), loadResources, channel());

    expect(outcome.type).toBe("exported");
    expect(outcome.type === "exported" ? outcome.warnings : []).toContainEqual({
      code: "item-left-out",
      page: "",
      place: "header",
      detail: "",
    });
    expect(existsSync(join(destination, "index.html"))).toBe(true);
  });

  it(
    "reports a folder with other files",
    async () => {
      const destination = tempDir();
      writeFileSync(join(destination, "notes.txt"), "mine");

      const outcome = await runExport(
        await job(sampleSite(), destination),
        loadResources,
        channel(),
      );

      expect(outcome).toEqual({
        type: "failed",
        code: "folder-not-empty",
        detail: "folder-not-empty",
      });
    },
    scaledTestTimeout(60_000),
  );

  it(
    "fails the build when the site's fonts didn't come with the job (2.2)",
    async () => {
      const destination = join(tempDir(), "site");

      const outcome = await runExport(
        { ...(await job(sampleSite(), destination)), fonts: [] },
        loadResources,
        channel(),
      );

      expect(outcome).toEqual({ type: "failed", code: "build-failed", detail: "missing-font" });
      expect(existsSync(destination)).toBe(false);
    },
    scaledTestTimeout(60_000),
  );

  it("reports anything unexpected as a failed build", async () => {
    const outcome = await runExport(
      await job(sampleSite(), tempDir()),
      async () => {
        throw new Error("resources missing");
      },
      channel(),
    );

    expect(outcome).toEqual({ type: "failed", code: "build-failed", detail: "unexpected" });
  });

  it(
    "stops when the main process cancels, writing nothing (R15)",
    async () => {
      const destination = join(tempDir(), "site");
      const controller = new AbortController();
      controller.abort();

      const outcome = await runExport(
        await job(sampleSite(), destination),
        loadResources,
        channel(controller.signal),
      );

      expect(outcome).toEqual({ type: "cancelled" });
      expect(existsSync(destination)).toBe(false);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "names an image over 50 megapixels, writing nothing (S12)",
    async () => {
      const destination = join(tempDir(), "site");
      const site = sampleSite();
      // The photo's first bytes, as a crafted site file could hold them: 30,000 × 30,000 pixels.
      const claim = pngHeader(30_000, 30_000, 29);
      const huge = {
        ...site,
        media: site.media.map((item) =>
          item.id === "hero-photo"
            ? { ...item, mimeType: "image/png" as const, data: claim }
            : item,
        ),
      };

      const outcome = await runExport(await job(huge, destination), loadResources, channel());

      expect(outcome).toEqual({
        type: "failed",
        code: "unreadable-image",
        detail: "unreadable-image",
        image: "hero-photo",
      });
      expect(existsSync(destination)).toBe(false);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "names an image too tall to export, writing nothing (#2851)",
    async () => {
      const destination = join(tempDir(), "site");
      const site = sampleSite();
      const tall = {
        ...site,
        media: site.media.map((item) =>
          item.id === "hero-photo"
            ? { ...item, mimeType: "image/png" as const, data: pngHeader(640, 20_000, 29) }
            : item,
        ),
      };

      const outcome = await runExport(await job(tall, destination), loadResources, channel());

      expect(outcome).toEqual({
        type: "failed",
        code: "image-too-tall",
        detail: "image-too-tall",
        image: "hero-photo",
      });
      expect(existsSync(destination)).toBe(false);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "names the page to rename when Windows keeps its name, writing nothing (R16)",
    async () => {
      const destination = join(tempDir(), "site");
      const site = sampleSite();
      const named = {
        ...site,
        pages: site.pages.map((page) =>
          page.path === "about" ? { ...page, path: "con", title: "Contact" } : page,
        ),
      };

      const outcome = await runExport(await job(named, destination), loadResources, channel());

      expect(outcome).toEqual({
        type: "failed",
        code: "reserved-name",
        detail: "reserved-name",
        page: "Contact",
      });
      expect(existsSync(destination)).toBe(false);
    },
    scaledTestTimeout(60_000),
  );
});
