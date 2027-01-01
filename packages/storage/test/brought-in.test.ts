import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createSite, migrateSite, type SiteDoc } from "@webforge/model";
import { testComponent, testImage } from "@webforge/model/testing";
import { copyWforgeFixture } from "@webforge/test-utils";
import { scaledTestTimeout, tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import {
  buildSiteFile,
  type CreateProjectStep,
  ProjectStore,
  packageContent,
  readSiteZip,
  readVersionSite,
  removeUnfinished,
  sitePackageOf,
  siteZipContent,
  writeSiteZip,
} from "../src/index.js";
import { fileRows } from "../src/testing.js";

// A new site's file built from another site (#2751, ADR 0029's addendum): a site's ZIP, or a
// version opened as a new site. It holds what the site it came from holds, row for row.

const tempDir = tempDirFactory("webforge-brought-in-");

const bytes = (text: string) => new TextEncoder().encode(text);

/**
 * A site at `path` with everything a new one brings: a photo, a file its code names, a component of
 * its own, the person's choices, and versions of each kind, the site changed after each.
 */
function fullSite(path: string): void {
  const store = ProjectStore.create(path, { name: "Rosa's Bakery" });
  try {
    const { hash } = store.putAsset({
      mediaId: "shop",
      data: bytes("the shop"),
      mime: "image/png",
      width: 4,
      height: 3,
      originalName: "Shop front.png",
    });
    const shop = testImage("shop", {
      hash,
      fileName: "Shop front.png",
      mimeType: "image/png",
      width: 4,
      height: 3,
      alt: "",
    });
    const site: SiteDoc = createSite({
      name: "Rosa's Bakery",
      language: "en",
      homeTitle: "Home",
      notFoundTitle: "Not found",
    });
    site.media = { [shop.id]: shop };
    const own = testComponent("card00000000000a");
    site.components = { [own.id]: own };
    const script = store.putBlob(bytes("let a;"), "text/javascript");
    site.code.bundled = [
      {
        url: "https://cdn.example.com/lib.js",
        file: "lib.js",
        hash: script,
        mime: "text/javascript",
      },
    ];
    // As reading a ZIP gives it: the same site, its keys in the model's order.
    store.saveSite(migrateSite(site));
    for (const [name, reason, renamed, kept] of [
      ["First", "manual", undefined, false],
      ["Tuesday", "daily", "Before the sale", true],
      ["Before the theme", "before-site-wide", undefined, false],
    ] as const) {
      const saved = store.saveVersion(name, reason);
      store.updateVersion(saved.id, { ...(renamed === undefined ? {} : { name: renamed }), kept });
      const home = site.pages[site.homePageId];
      if (home !== undefined) home.title = `After ${name}`;
      store.saveSite(migrateSite(site));
    }
    store.writeMeta("editorMode", "content");
    store.writeMeta("exportChoices", store.readMeta("exportChoices"));
    store.writeMeta("siteCheckIgnored", ["links:home"]);
  } finally {
    store.close();
  }
}

/** The rows of the file at `path`, whatever order its blobs were stored in. */
function rowsOf(path: string) {
  const { stamp: _stamp, blobs, ...rows } = fileRows(path);
  const byHash = (row: unknown) => String((row as unknown[])[0]);
  return { ...rows, blobs: blobs.toSorted((a, b) => (byHash(a) < byHash(b) ? -1 : 1)) };
}

/** What `read` makes of the store at `path`, opened as the thread opens it: to read only. */
function reading<T>(path: string, read: (store: ProjectStore) => T): T {
  const store = ProjectStore.open(path, { readOnly: true });
  try {
    return read(store);
  } finally {
    store.close();
  }
}

/** What a site's ZIP of the site at `path` holds, read. */
async function zipOf(path: string) {
  const zip = join(tempDir(), "site.zip");
  await reading(path, (store) => writeSiteZip(store, zip));
  return readSiteZip(readFileSync(zip));
}

describe("a new site's file built from another site (#2751)", () => {
  it("holds every row of the site its ZIP was saved from", async () => {
    const dir = tempDir();
    const original = join(dir, "original.wforge");
    fullSite(original);

    const zip = await zipOf(original);
    buildSiteFile(join(dir, "copy.wforge"), zip.name, siteZipContent(zip));

    const copy = rowsOf(join(dir, "copy.wforge"));
    expect(copy).toEqual(rowsOf(original));
    // Nothing left out of the comparison: each part is there.
    expect(copy.versions).toHaveLength(3);
    expect(copy.assets).toHaveLength(1);
    expect(copy.meta.length).toBeGreaterThanOrEqual(3);
    expect(copy.documents.map((row) => (row as unknown[])[0])).toContain("components");
  });

  it("holds a version's site, its files and the person's choices, and no versions", () => {
    const dir = tempDir();
    const original = join(dir, "original.wforge");
    fullSite(original);
    const { pack, site } = reading(original, (store) => {
      const [, tuesday] = store.listVersions();
      const read = readVersionSite(store, tuesday?.id ?? "");
      if (read.status !== "ok") throw new Error(`The version is ${read.status}`);
      return { pack: sitePackageOf(store, read.site), site: read.site };
    });
    expect(site.pages[site.homePageId]?.title).toBe("After First");

    buildSiteFile(join(dir, "copy.wforge"), "Copy", packageContent(pack));

    reading(join(dir, "copy.wforge"), (copy) => {
      // The version's own name; "Copy" is only the one its file was made with (#3147).
      expect(copy.info.name).toBe(site.settings.general.name);
      expect(copy.readSite()).toEqual(site);
      expect(copy.listAssets().map(({ mediaId }) => mediaId)).toEqual(["shop"]);
      expect(copy.hasBlob(site.code.bundled?.[0]?.hash ?? "")).toBe(true);
      expect(copy.readMeta("editorMode")).toBe("content");
      expect(copy.readMeta("siteCheckIgnored")).toEqual(["links:home"]);
      expect(copy.listVersions()).toEqual([]);
    });
  });

  it.each([2, 3])(
    "brings a format %i file's versions, read without changing the file",
    (format) => {
      const path = copyWforgeFixture(format, tempDir());
      const before = fileRows(path);

      const versions = reading(path, (store) =>
        store.listVersions().map(({ id }) => readVersionSite(store, id).status),
      );

      expect(versions.length).toBeGreaterThan(0);
      expect(versions).not.toContain("not-found");
      expect(fileRows(path)).toEqual(before);
    },
  );

  it("says a version that isn't there, or isn't a site, can't be read, and why", () => {
    const path = join(tempDir(), "site.wforge");
    const store = ProjectStore.create(path, { name: "Bakery" });
    store.commit([{ type: "put", id: "theme", kind: "theme", content: { preset: "light" } }]);
    const { id } = store.saveVersion("Damaged", "manual");
    store.close();

    reading(path, (read) => {
      expect(readVersionSite(read, "gone")).toEqual({ status: "not-found" });
      expect(readVersionSite(read, id)).toMatchObject({ status: "unreadable", reason: "invalid" });
    });
  });

  it.each(["store the images", "save the site", "flush the new file"] as const)(
    "leaves the file it would replace, and nothing else, when %s fails",
    async (failing) => {
      const dir = tempDir();
      const original = join(dir, "original.wforge");
      fullSite(original);
      const before = fileRows(original);
      const zip = await zipOf(original);

      expect(() =>
        buildSiteFile(original, zip.name, siteZipContent(zip), (step: CreateProjectStep, run) => {
          const result = run();
          if (step === failing) throw new Error("The disk is full");
          return result;
        }),
      ).toThrow("The disk is full");

      expect(readdirSync(dir)).toEqual(["original.wforge"]);
      expect(fileRows(original)).toEqual(before);
    },
  );

  it(
    "takes more than 1,000 Media items, and a file name over 255 characters (#2751)",
    () => {
      const path = join(tempDir(), "many.wforge");
      const longName = `${"x".repeat(300)}.png`;
      const assets = Array.from({ length: 1_001 }, (_, index) => ({
        asset: {
          mediaId: `photo-${index}`,
          data: bytes(`photo ${index}`),
          mime: "image/png",
          originalName: index === 0 ? longName : `${index}.png`,
        },
      }));
      const site = createSite({
        name: "Many",
        language: "en",
        homeTitle: "Home",
        notFoundTitle: "Not found",
      });

      buildSiteFile(path, "Many", { assets, site });

      reading(path, (store) => {
        expect(store.listAssets()).toHaveLength(1_001);
        expect(store.readAsset("photo-0")?.originalName).toBe(longName);
      });
    },
    scaledTestTimeout(60_000),
  );

  it("removes what a stopped build left beside a site, and nothing else", () => {
    const dir = tempDir();
    const uuid = "0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d";
    for (const name of [
      "Bakery.wforge",
      `.Bakery.wforge.${uuid}.tmp`,
      `.Salon.wforge.${uuid}.tmp`,
      ".Bakery.wforge.notes.tmp",
    ]) {
      writeFileSync(join(dir, name), "x");
    }

    removeUnfinished(join(dir, "Bakery.wforge"));

    expect(readdirSync(dir).toSorted()).toEqual(
      [".Bakery.wforge.notes.tmp", `.Salon.wforge.${uuid}.tmp`, "Bakery.wforge"].toSorted(),
    );
  });
});
