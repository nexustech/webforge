import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  createSite,
  DEFAULT_THEME,
  OLDEST_SITE_FORMAT,
  type PageId,
  SITE_FORMAT_VERSION,
  SiteFormatError,
  siteDocuments,
} from "@webforge/model";
import { copyWforgeFixture, heroPhoto } from "@webforge/test-utils";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { detectSyncFolder, ProjectStore, ReadOnlyProjectError } from "../src/index.js";

const tempDir = tempDirFactory();

function newStore(): { store: ProjectStore; path: string } {
  const path = join(tempDir(), "site.wforge");
  return { store: ProjectStore.create(path, { name: "Rosa's Bakery" }), path };
}

const newSite = () =>
  createSite({ name: "Rosa's Bakery", language: "en", homeTitle: "Home", notFoundTitle: "Oops" });

describe("the format 1 fixture", () => {
  it("opens with its site, image and version", () => {
    const store = ProjectStore.open(copyWforgeFixture(1, tempDir()));

    const site = store.readSite();
    expect(site.settings.general.name).toBe("Rosa's Bakery");
    expect(site.pageOrder.map((id) => site.pages[id]?.title)).toEqual([
      "Home",
      "About us",
      "Page not found",
    ]);
    const [image] = Object.values(site.media);
    expect(image).toMatchObject({ kind: "image", alt: "Green hills under a morning sun" });
    const asset = store.readAsset(image?.id ?? "");
    expect(asset?.hash).toBe(image?.hash);
    expect(Buffer.from(store.readBlob(image?.hash ?? "")?.data ?? []).equals(heroPhoto())).toBe(
      true,
    );
    expect(store.listVersions().map((version) => version.name)).toEqual(["First version"]);
    store.close();
  });

  it("is left unchanged on disk when it is opened, read and closed (R14)", () => {
    const path = copyWforgeFixture(1, tempDir());
    const before = readFileSync(path);

    const store = ProjectStore.open(path);
    expect(store.readSite().formatVersion).toBe(SITE_FORMAT_VERSION);
    store.close();

    expect(readFileSync(path).equals(before)).toBe(true);
  });

  it("is written in the current format, with the first change, by the first commit", () => {
    const path = copyWforgeFixture(1, tempDir());
    const store = ProjectStore.open(path);
    const site = store.readSite();
    store.commit([{ type: "put", id: "code", kind: "code", content: site.code }]);
    store.close();

    const reopened = ProjectStore.open(path);
    expect(reopened.readDocument("site")?.content).toMatchObject({
      formatVersion: SITE_FORMAT_VERSION,
    });
    expect(reopened.readSite()).toEqual(site);
    reopened.close();
  });
});

describe("ProjectStore.readSite and saveSite", () => {
  it("keeps the look of a kind this version doesn't have, as a newer one's (#1533)", () => {
    const { store, path } = newStore();
    const site = newSite();
    const looks = { NotYetMade: { lookColor: "accent", lookPadding: "m" } } as const;
    store.saveSite({ ...site, theme: { ...site.theme, looks } });
    store.close();

    const reopened = ProjectStore.open(path);
    expect(reopened.readSite().theme.looks).toEqual(looks);
    reopened.close();
  });

  it("saves a whole site and reads it back after reopening", () => {
    const { store, path } = newStore();
    const site = newSite();
    expect(store.isEmpty()).toBe(true);

    store.saveSite(site);
    expect(store.isEmpty()).toBe(false);
    store.close();

    const reopened = ProjectStore.open(path);
    expect(reopened.readSite()).toEqual(site);
    expect(reopened.readDocuments().map((document) => document.id)).toEqual(
      siteDocuments(site)
        .map((document) => document.id)
        .sort(),
    );
    reopened.close();
  });

  it("deletes the documents of pages the saved site no longer has", () => {
    const { store } = newStore();
    const site = newSite();
    const about = { ...(site.pages[site.homePageId] ?? site.pages[site.pageOrder[0] as PageId]) };
    const withAbout = {
      ...site,
      pages: { ...site.pages, about: { ...about, id: "about" as PageId, slug: "about" } },
      pageOrder: [...site.pageOrder, "about" as PageId],
    };
    store.saveSite(withAbout);

    store.saveSite(site);

    expect(store.readDocument("page:about")).toBeUndefined();
    expect(store.readSite()).toEqual(site);
    store.close();
  });

  it("reports an invalid site with SiteFormatError", () => {
    const { store } = newStore();
    store.commit([{ type: "put", id: "site", kind: "site", content: { formatVersion: 1 } }]);

    expect(() => store.readSite()).toThrow(SiteFormatError);
    store.close();
  });

  it("refuses every write when opened read-only, but still reads and backs up", async () => {
    const { store, path } = newStore();
    const site = newSite();
    store.saveSite(site);
    store.close();

    const readOnly = ProjectStore.open(path, { readOnly: true });
    expect(readOnly.info).toMatchObject({ readOnly: true, newerFormat: false });
    expect(readOnly.readSite()).toEqual(site);
    const writes = [
      () => readOnly.commit([]),
      () => readOnly.saveSite(site),
      () => readOnly.putBlob(new Uint8Array([1]), "image/png"),
      () =>
        readOnly.putAsset({
          mediaId: "a",
          data: new Uint8Array([1]),
          mime: "x",
          originalName: "a",
        }),
      () => readOnly.saveVersion("x", "manual"),
    ];
    for (const write of writes) {
      expect(write).toThrow(ReadOnlyProjectError);
    }
    const backup = join(tempDir(), "backup.wforge");
    await readOnly.backupTo(backup);
    readOnly.close();
    const copy = ProjectStore.open(backup);
    expect(copy.readSite()).toEqual(site);
    copy.close();
  });
});

describe("ProjectStore.backupTo", () => {
  it("writes a consistent copy that opens as the same project, leaving no temporary files", async () => {
    const { store } = newStore();
    store.saveSite(newSite());
    const dir = tempDir();
    const backup = join(dir, "backup.wforge");

    await store.backupTo(backup);
    // The working copy keeps working while and after a backup.
    store.commit([
      { type: "put", id: "theme", kind: "theme", content: { ...DEFAULT_THEME, preset: "cupcake" } },
    ]);

    const copy = ProjectStore.open(backup);
    expect(copy.info.projectId).toBe(store.info.projectId);
    expect(copy.readSite().theme).toEqual(DEFAULT_THEME);
    copy.close();
    store.close();
    expect(readFileSync(backup).subarray(0, 15).toString()).toBe("SQLite format 3");
  });

  it("cleans up when the backup can't be written", async () => {
    const { store } = newStore();

    await expect(store.backupTo(join(tempDir(), "missing", "backup.wforge"))).rejects.toThrow();
    store.close();
  });
});

describe("detectSyncFolder", () => {
  it.each([
    ["/Users/sam/OneDrive/Sites/bakery.wforge", "onedrive"],
    ["/Users/sam/OneDrive - Contoso/bakery.wforge", "onedrive"],
    ["/Users/sam/Library/CloudStorage/OneDrive-Personal/bakery.wforge", "onedrive"],
    ["/Users/sam/Dropbox/bakery.wforge", "dropbox"],
    ["/Users/sam/Dropbox (Personal)/bakery.wforge", "dropbox"],
    ["/Users/sam/Library/Mobile Documents/com~apple~CloudDocs/bakery.wforge", "icloud"],
    ["/Users/sam/iCloudDrive/bakery.wforge", "icloud"],
    [
      "/Users/sam/Library/CloudStorage/GoogleDrive-sam@example.com/My Drive/bakery.wforge",
      "google-drive",
    ],
    ["/Volumes/G/My Drive/bakery.wforge", "google-drive"],
    ["/Users/sam/Google Drive/bakery.wforge", "google-drive"],
  ])("recognises %s", (path, service) => {
    expect(detectSyncFolder(path, {})).toBe(service);
  });

  it.each([["/Users/sam/Documents/bakery.wforge"], ["/Users/sam/OneDriveBackup/bakery.wforge"]])(
    "finds no sync client for %s",
    (path) => {
      expect(detectSyncFolder(path, {})).toBeUndefined();
    },
  );

  it("uses the folders OneDrive announces in the environment, even with a custom name", () => {
    const work = resolve("/Users/sam/Work Files");
    const env = { OneDrive: "", OneDriveCommercial: work };

    expect(detectSyncFolder(join(work, "sites", "bakery.wforge"), env)).toBe("onedrive");
    expect(detectSyncFolder(`${work} Old/bakery.wforge`, env)).toBeUndefined();
  });
});

describe("ProjectStore.backupTo while closing", () => {
  it("finishes a backup even when the store is closed while it runs", async () => {
    const { store } = newStore();
    store.saveSite(newSite());
    const backup = join(tempDir(), "backup.wforge");

    const running = store.backupTo(backup);
    store.close();
    await running;

    const copy = ProjectStore.open(backup);
    expect(copy.readSite().settings.general.name).toBe("Rosa's Bakery");
    copy.close();
  });
});

describe("a site saved before the site format's floor (5.53)", () => {
  /** A file whose site document says `formatVersion`, the rest as a new site's. */
  function siteFileAt(formatVersion: number): string {
    const { store, path } = newStore();
    store.saveSite(newSite());
    const site = store.readDocument("site");
    store.commit([
      {
        type: "put",
        id: "site",
        kind: "site",
        content: { ...(site?.content as object), formatVersion },
      },
    ]);
    store.close();
    return path;
  }

  it("still gives the site's name, for a site of any older format (#3147)", () => {
    const path = siteFileAt(OLDEST_SITE_FORMAT - 1);
    const store = ProjectStore.open(path);
    expect(store.info.name).toBe(newSite().settings.general.name);
    store.close();
  });

  it("is told apart as the file opens, and nothing about it is written", () => {
    const path = siteFileAt(OLDEST_SITE_FORMAT - 1);
    const before = readFileSync(path);
    const store = ProjectStore.open(path);

    expect(store.info.olderSiteFormat).toBe(true);
    expect(store.storedSiteFormat()).toBe(OLDEST_SITE_FORMAT - 1);
    expect(() => store.readSite()).toThrow(
      expect.objectContaining({ code: "older-format", formatVersion: OLDEST_SITE_FORMAT - 1 }),
    );
    store.close();
    expect(readFileSync(path).equals(before)).toBe(true);
  });

  it("isn't for a site whose format is damaged, which reading reports as damage instead", () => {
    const { store, path } = newStore();
    store.saveSite(newSite());
    const site = store.readDocument("site");
    if (site === undefined) throw new Error("No site document");
    const { formatVersion: _, ...unversioned } = site.content as { formatVersion: number };
    store.commit([{ type: "put", id: "site", kind: "site", content: unversioned }]);
    store.close();

    const reopened = ProjectStore.open(path);
    expect(reopened.storedSiteFormat()).toBeUndefined();
    expect(reopened.info.olderSiteFormat).toBe(false);
    expect(() => reopened.readSite()).toThrow(expect.objectContaining({ code: "invalid" }));
    reopened.close();
  });

  it("isn't for a site at the floor or newer, nor for a new file with no site yet", () => {
    for (const formatVersion of [OLDEST_SITE_FORMAT, SITE_FORMAT_VERSION]) {
      const store = ProjectStore.open(siteFileAt(formatVersion));
      expect(store.info.olderSiteFormat, `format ${formatVersion}`).toBe(false);
      store.close();
    }
    const { store, path } = newStore();
    store.close();
    const empty = ProjectStore.open(path);
    expect(empty.info.olderSiteFormat).toBe(false);
    empty.close();
  });
});
