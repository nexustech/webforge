import { createHash } from "node:crypto";
import { readFileSync, statSync, utimesSync } from "node:fs";
import { join } from "node:path";
import {
  changedDocuments,
  createSite,
  type MediaId,
  pageDocumentId,
  type SiteDoc,
} from "@webforge/model";
import { pngHeader } from "@webforge/model/testing";
import { ProjectStore, SiteFileWriter } from "@webforge/storage";
import { heroPhoto } from "@webforge/test-utils";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writerOutcome } from "../shared/storage-writer-protocol.js";
import { UndoReach } from "./clean-up.js";
import type { ProjectSession } from "./project-session.js";
import { scoped as scopedSite, sessionForTest } from "./project-session.test-helper.js";
import type { StorageWriter } from "./storage-writer.js";
import { inlineStorageWriter } from "./storage-writer.test-helper.js";

// Version History's Clean up while the site is open (4.6, option B): it keeps what Undo can bring
// back and what a publish holds, and gives the rest back to the disk.

const tempDir = tempDirFactory("webforge-clean-up-");
let dir: string;
let path: string;
let session: ProjectSession;

const SHOP = "shop" as MediaId;
const PHOTO = pngHeader(40, 30, 4096);

/** `site` with an image Media item `id` of `hash`. */
function withImage(site: SiteDoc, id: MediaId, hash: string): SiteDoc {
  return {
    ...site,
    media: {
      ...site.media,
      [id]: {
        id,
        kind: "image",
        hash,
        name: id,
        fileName: `${id}.png`,
        mimeType: "image/png",
        width: 40,
        height: 30,
        alt: "",
      },
    },
  };
}

/** `site` without Media item `id`. */
function without(site: SiteDoc, id: MediaId): SiteDoc {
  const { [id]: _gone, ...media } = site.media;
  return { ...site, media };
}

const blank = () =>
  createSite({ name: "Bakery", language: "en", homeTitle: "Home", notFoundTitle: "Not found" });

/**
 * A site file whose site has `shop` in Media, beside 5 MB that nothing names: what earlier
 * openings left, which Clean up gives back.
 */
function siteFile(): { readonly site: SiteDoc; readonly hash: string } {
  const store = ProjectStore.create(path, { name: "Bakery" });
  const { hash } = store.putAsset({
    mediaId: SHOP,
    data: PHOTO,
    mime: "image/png",
    originalName: "shop.png",
  });
  const site = withImage(blank(), SHOP, hash);
  store.saveSite(site);
  store.putBlob(new Uint8Array(5 * 1024 * 1024).fill(9), "image/png");
  store.close();
  return { site, hash };
}

const sessionId = () => session.current()?.sessionId ?? "";
const scoped = () => session.forSession(sessionId());

async function save(from: SiteDoc, to: SiteDoc): Promise<void> {
  expect(await session.commit(changedDocuments(from, to), sessionId())).toEqual({
    status: "saved",
  });
}

beforeEach(() => {
  dir = tempDir();
  path = join(dir, "Bakery.wforge");
  session = sessionForTest();
  // Failures are logged by design; keep test output clean.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(async () => {
  await session.close();
  vi.restoreAllMocks();
});

describe("Clean up while the site is open (4.6)", () => {
  it("keeps an image deleted and saved since the site opened, which Undo brings back", async () => {
    const { site, hash } = siteFile();
    await session.open(path);
    await session.readSite();

    // The image deleted from Media, and the change saved.
    const deleted = without(site, SHOP);
    await save(site, deleted);
    const cleaned = await session.cleanUp(sessionId());
    // Undo puts it back, and autosave saves that.
    await save(deleted, site);

    expect(cleaned).toMatchObject({ status: "cleaned" });
    expect(cleaned.status === "cleaned" ? cleaned.freedBytes : 0).toBeGreaterThan(4 * 1024 * 1024);
    expect([...((await scoped().readMedia(hash))?.data ?? [])]).toEqual([...PHOTO]);
  });

  it("keeps an image imported since the site opened, though its Media item has gone", async () => {
    siteFile();
    await session.open(path);
    const site = (await session.readSite()) as { readonly site: SiteDoc };
    const imported = await scoped().importFile("added", "added.png", {
      data: pngHeader(80, 60, 4096),
    });
    if (imported.status !== "stored") throw new Error("not imported");
    const added = withImage(site.site, "added" as MediaId, imported.hash);
    await save(site.site, added);
    await save(added, site.site);

    await session.cleanUp(sessionId());
    await save(site.site, added);

    expect([...((await scoped().readMedia(imported.hash))?.data ?? [])]).toEqual([
      ...pngHeader(80, 60, 4096),
    ]);
  });

  it("keeps what a version read to restore reaches, after the version is deleted", async () => {
    // Only a version has the image: the site lost it in an earlier opening.
    const store = ProjectStore.create(path, { name: "Bakery" });
    const { hash } = store.putAsset({
      mediaId: SHOP,
      data: PHOTO,
      mime: "image/png",
      originalName: "shop.png",
    });
    store.saveSite(withImage(blank(), SHOP, hash));
    const version = store.saveVersion("With the photo", "manual");
    store.saveSite(blank());
    store.close();
    await session.open(path);

    expect(await scoped().readVersionSite(version.id)).toMatchObject({ status: "ok" });
    await scoped().deleteVersion(version.id);
    await session.cleanUp(sessionId());

    expect([...((await scoped().readMedia(hash))?.data ?? [])]).toEqual([...PHOTO]);
  });

  it("keeps the documents a publish holds until it lets go of them (4.5)", async () => {
    const { site } = siteFile();
    await session.open(path);
    await session.readSite();
    const named = (name: string): SiteDoc => ({
      ...site,
      settings: { ...site.settings, general: { ...site.settings.general, name } },
    });
    // Published after a change: its documents are neither the site as it opened nor as it is.
    await save(site, named("Rosa's"));
    const reader = ProjectStore.open(path, { readOnly: true });
    const published = reader.readManifest();
    reader.close();
    const release = session.holdManifest(published);
    await save(named("Rosa's"), named("Rosa's Bakery"));
    const publishVersion = () =>
      scoped().saveVersion({
        name: "",
        reason: "on-publish",
        kept: 20,
        documents: published,
      });

    await session.cleanUp(sessionId());
    expect(await publishVersion()).toMatchObject({ status: "saved" });

    // Let go of, they're cleaned up like any other.
    const second = session.holdManifest(published);
    second();
    release();
    await scoped().deleteVersion(
      ((await scoped().listVersions()) as { versions: { id: string }[] }).versions[0]?.id ?? "",
    );
    await session.cleanUp(sessionId());
    expect(await publishVersion()).toMatchObject({ status: "failed" });
  });

  it("does nothing for another opening, or without a site", async () => {
    expect(await session.cleanUp("9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d")).toEqual({
      status: "failed",
      reason: "no-site",
    });
    siteFile();
    await session.open(path);
    expect(await session.cleanUp("9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d")).toEqual({
      status: "failed",
      reason: "stale-session",
    });
  });

  it("asks what Undo can bring back only once it may clean up: not for another opening or a read-only site (#2746)", async () => {
    const keep = vi.spyOn(UndoReach.prototype, "keep");
    siteFile();
    await session.open(path);
    await session.cleanUp("9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d");
    expect(keep).not.toHaveBeenCalled();

    const info = Object.getOwnPropertyDescriptor(ProjectStore.prototype, "info")?.get;
    const readOnly = vi.spyOn(ProjectStore.prototype, "info", "get").mockImplementation(function (
      this: ProjectStore,
    ) {
      return { ...info?.call(this), readOnly: true };
    });
    expect(await session.cleanUp(sessionId())).toEqual({ status: "failed", reason: "read-only" });
    expect(keep).not.toHaveBeenCalled();

    readOnly.mockRestore();
    expect((await session.cleanUp(sessionId())).status).not.toBe("failed");
    expect(keep).toHaveBeenCalledOnce();
  });
});

describe("the clean-up as the site closes (A1, #664)", () => {
  it("collects the file's garbage as the site closes, keeping what it and its versions use (A1)", async () => {
    const path = join(dir, "site.wforge");
    const site = createSite({
      name: "Rosa's",
      language: "en",
      homeTitle: "Home",
      notFoundTitle: "Oops",
    });
    // A photo in Media, a version, and bytes nothing names (an import that was undone).
    const store = ProjectStore.create(path, { name: "Rosa's" });
    const { hash: photo } = store.putAsset({
      mediaId: "shop",
      data: heroPhoto(),
      mime: "image/jpeg",
      originalName: "shop.jpg",
    });
    const shop = "shop" as MediaId;
    site.media[shop] = {
      id: shop,
      kind: "image",
      hash: photo,
      name: "shop",
      fileName: "shop.jpg",
      mimeType: "image/jpeg",
      width: 1600,
      height: 1000,
      alt: "",
    };
    store.saveSite(site);
    store.saveVersion("First", "manual");
    const unused = store.putBlob(new Uint8Array([1, 2, 3]), "application/octet-stream");
    store.close();

    // The home page saved twice, as autosave does while it is edited.
    await session.open(path);
    const home = pageDocumentId(site.homePageId);
    const page = site.pages[site.homePageId];
    const saves = ["Fresh bread", "Fresh rolls"].map((title) => ({ ...page, title }));
    for (const content of saves) {
      expect(await session.commit([{ type: "put", id: home, kind: "page", content }])).toEqual({
        status: "saved",
      });
    }
    await session.close();

    const blobOf = (content: unknown) =>
      createHash("sha256").update(JSON.stringify(content)).digest("hex");
    const after = ProjectStore.open(path);
    try {
      expect(after.hasBlob(blobOf(saves[0]))).toBe(false);
      expect(after.hasBlob(unused)).toBe(false);
      expect(after.hasBlob(blobOf(saves[1]))).toBe(true);
      expect(after.hasBlob(photo)).toBe(true);
      expect(after.readAsset("shop")?.hash).toBe(photo);
      const [version] = after.listVersions();
      expect(after.readVersion(version?.id ?? "")).toContainEqual({
        id: home,
        kind: "page",
        content: JSON.parse(JSON.stringify(page)),
      });
    } finally {
      after.close();
    }
  });

  it("still closes the site when its file can't be cleaned up, and logs why", async () => {
    const path = join(dir, "site.wforge");
    await session.create(path);
    vi.spyOn(SiteFileWriter.prototype, "cleanUp").mockImplementation(() => {
      throw new Error("disk full");
    });

    await session.close();

    expect(session.current()).toBeNull();
    expect(vi.mocked(console.error)).toHaveBeenCalled();
    // The file is closed: another connection can open it for writing.
    ProjectStore.open(path).close();
  });

  it("leaves the file of a site opened and closed unchanged as it was: no sync, no backup", async () => {
    const path = join(dir, "site.wforge");
    await session.create(path);
    await session.close();
    const before = readFileSync(path);
    // An hour ago, so a write in this test can't share its modified time.
    const then = new Date(Date.now() - 3_600_000);
    utimesSync(path, then, then);

    await session.open(path);
    await session.close();

    expect(statSync(path).mtimeMs).toBe(then.getTime());
    expect(readFileSync(path).equals(before)).toBe(true);
  });

  it("leaves a read-only site's file alone as it closes, without logging a failure", async () => {
    const path = join(dir, "site.wforge");
    await session.create(path);
    // A store the editor shows read-only, as a newer format will be once it can show one.
    const info = Object.getOwnPropertyDescriptor(ProjectStore.prototype, "info")?.get;
    vi.spyOn(ProjectStore.prototype, "info", "get").mockImplementation(function (
      this: ProjectStore,
    ) {
      return { ...info?.call(this), readOnly: true };
    });
    // The clean-up a site's close runs on the storage writer (#1992: the store has no collector).
    const cleanUp = vi.spyOn(SiteFileWriter.prototype, "cleanUp");

    await session.close();

    expect(cleanUp).not.toHaveBeenCalled();
    expect(vi.mocked(console.error)).not.toHaveBeenCalled();
  });

  it("tells the close's clean-up when the opening saved a change, and only then (#2247, #661)", async () => {
    const inline = inlineStorageWriter();
    const closes: unknown[] = [];
    const recording: StorageWriter = {
      ...inline,
      ask: async (type, request) => {
        if (type === "clean-up") closes.push(request);
        return inline.ask(type, request);
      },
    };
    const watched = sessionForTest({}, { writer: recording });
    const path = join(dir, "Edited.wforge");
    await watched.create(path);
    await watched.close();
    await watched.open(path);
    const edit = createSite({
      name: "Edited",
      language: "en",
      homeTitle: "Home",
      notFoundTitle: "Not found",
    });
    await watched.commit(changedDocuments(undefined, edit), watched.current()?.sessionId);
    await watched.close();
    // Opened again, unedited: nothing to tell.
    await watched.open(path);
    await watched.close();

    expect(closes).toEqual([
      { sitePath: path },
      { sitePath: path, edited: true },
      { sitePath: path },
    ]);
  });
});

describe("Clean up's suggestion (#2255)", () => {
  it("moves the suggestion's mark after a Clean up whose collection committed, and only then (#2255)", async () => {
    const cases = [
      [{ status: "cleaned", blobs: 0, bytes: 0, assets: 0, vacuumed: true, freedBytes: 0 }, true],
      // Its VACUUM failed after the collection committed: nothing of this sitting is left over.
      [{ status: "failed", collected: true }, true],
      // Its collection failed and rolled back: this sitting's leftovers are still there.
      [{ status: "failed" }, false],
    ] as const;
    for (const [index, [answer, moves]] of cases.entries()) {
      const inline = inlineStorageWriter();
      const answering: StorageWriter = {
        ...inline,
        ask: async (type, request) =>
          type === "clean-up" ? writerOutcome(type, answer) : inline.ask(type, request),
      };
      let made: ProjectStore | undefined;
      const watched = sessionForTest(
        {},
        {
          writer: answering,
          createStore: (path, name) => {
            made = ProjectStore.create(path, { name });
            return made;
          },
        },
      );
      await watched.create(join(dir, `Mark ${index}.wforge`));
      if (made === undefined) throw new Error("No store made");
      const noted = vi.spyOn(made, "noteCleanedUp");

      await watched.cleanUp(watched.current()?.sessionId ?? "");

      expect(noted, JSON.stringify(answer)).toHaveBeenCalledTimes(moves ? 1 : 0);
      await watched.close();
    }
  });

  it("measures what Clean up would give back keeping what Clean up keeps (#2255)", async () => {
    const inline = inlineStorageWriter();
    const cleanUpKeeps: string[][] = [];
    const recording: StorageWriter = {
      ...inline,
      ask: async (type, request) => {
        if (type === "clean-up" && "keep" in request) cleanUpKeeps.push([...(request.keep ?? [])]);
        return inline.ask(type, request);
      },
    };
    let made: ProjectStore | undefined;
    const watched = sessionForTest(
      {},
      {
        writer: recording,
        createStore: (path, name) => {
          made = ProjectStore.create(path, { name });
          return made;
        },
      },
    );
    await watched.create(join(dir, "Same keep.wforge"));
    if (made === undefined) throw new Error("No store made");
    const measured = vi.spyOn(made, "reclaimable");
    // Something Undo can bring back, which both keep.
    const code = new TextEncoder().encode("window.kept = 1;");
    const stored = await scopedSite(watched).storeBlobs([{ data: code, mime: "text/javascript" }]);
    expect(stored.status).toBe("stored");
    const sessionId = watched.current()?.sessionId ?? "";

    await watched.forSession(sessionId).listVersions();
    await watched.cleanUp(sessionId);

    const [listKeep] = measured.mock.calls.at(-1) ?? [];
    expect([...(listKeep ?? [])].sort()).toEqual([...(cleanUpKeeps[0] ?? [])].sort());
    expect(cleanUpKeeps[0]?.length).toBeGreaterThan(0);
    await watched.close();
  });
});

describe("UndoReach", () => {
  it("lets go of what a publish holds as the site closes, though the publish never let go (4.5)", () => {
    const { site, hash } = siteFile();
    const store = ProjectStore.open(path);
    try {
      // Published with the photo, which the site then lost.
      const published = store.readManifest();
      store.saveSite(without(site, SHOP));
      const reach = new UndoReach();
      reach.hold(published);
      expect([...(reach.keep(store) ?? [])]).toContain(hash);

      reach.reset();

      expect([...(reach.keep(store) ?? [])]).not.toContain(hash);
    } finally {
      store.close();
    }
  });
});
