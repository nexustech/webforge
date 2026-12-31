import { createHash } from "node:crypto";
import { copyFileSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { VersionReason } from "@webforge/model";
import { testSite } from "@webforge/model/testing";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import {
  buildSiteFile,
  ProjectFileError,
  ProjectStore,
  SiteFileWriter,
  worthGivingBack,
} from "../src/index.js";
import { collectGarbageAt } from "./support/collect-garbage.js";

// The storage writer's connection (R13b, ADR 0013): it writes imports, pasted and downloaded files
// beside the store's own connection, with the content fingerprint, so the file still opens, and
// cleans the file up as its site closes (#664).

const tempDir = tempDirFactory();

function createProject(): string {
  const path = join(tempDir(), "site.wforge");
  ProjectStore.create(path, { name: "Writer" }).close();
  return path;
}

/** The rows `sql` reads from the file at `path`, with its own read-only connection. */
function rowsOf(path: string, sql: string, params: readonly unknown[] = []): unknown[][] {
  const db = new Database(path, { readonly: true });
  try {
    return db
      .prepare(sql)
      .raw()
      .all(...params) as unknown[][];
  } finally {
    db.close();
  }
}

const photo = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const sha = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
const asset = (mediaId: string) => ({
  mediaId,
  data: photo,
  mime: "image/jpeg",
  width: 10,
  height: 8,
  originalName: "shop.jpg",
});

/**
 * Versions saved oldest first, brought in as a site's ZIP brings them, with ids chosen so the
 * table's key (`id`) orders them neither as saved nor the reverse; two deleted, so rowids have
 * gaps; and two publishes on the same date, so which one the live site came from rests on rowid
 * by both of `LIVE_SITE_VERSIONS`' rules (#2205). Gives the file's path.
 */
function projectWithVersions(): string {
  const path = join(tempDir(), "site.wforge");
  const saved: [string, VersionReason][] = [
    ["v6", "daily"],
    ["v3", "on-publish"],
    ["v8", "daily"],
    ["v1", "on-publish"],
    ["v5", "manual"],
    ["v2", "daily"],
    ["v7", "manual"],
    ["v4", "daily"],
  ];
  const site = testSite();
  const versions = saved.map(([id, reason], index) => ({
    version: { id, name: id, reason, createdAt: `2026-11-0${index + 1}T09:00:00.000Z` },
    site,
  }));
  // Given newest first, as a ZIP lists them.
  buildSiteFile(path, "Writer", { assets: [], site, versions: versions.reverse() });
  const store = ProjectStore.open(path);
  const publish = { destinationId: "d1", publishedAt: "2026-11-09T10:00:00.000Z" } as const;
  store.recordPublish("v3", { ...publish, check: "live" });
  store.recordPublish("v1", { ...publish, check: "live" });
  store.deleteVersion("v8");
  store.deleteVersion("v5");
  // Garbage, so the clean-up has something to collect as well as the space to give back.
  store.putBlob(new Uint8Array(64 * 1024).fill(3), "image/png");
  store.close();
  return path;
}

/**
 * What orders the versions of the file at `path`: Version History's list, newest first, with the
 * versions the live site came from; the versions left once pruning keeps two of Webforge's, on a
 * copy; and each version's rowid.
 */
function versionOrder(path: string) {
  const store = ProjectStore.open(path);
  const listed = store.listVersions().map(({ id, liveSite }) => ({ id, liveSite }));
  store.close();
  const copy = join(tempDir(), "pruned.wforge");
  copyFileSync(path, copy);
  const pruning = ProjectStore.open(copy);
  pruning.pruneAutoVersions(2);
  const pruned = pruning.listVersions().map(({ id }) => id);
  pruning.close();
  return { listed, pruned, rowids: rowsOf(path, "SELECT id, rowid FROM versions ORDER BY id") };
}

/**
 * Copies the versions of the file at `path` back into their table in key order, as a VACUUM that
 * renumbered rowids would leave it: what the tests of the order must tell apart (#2205).
 */
function renumberInKeyOrder(path: string): void {
  const db = new Database(path);
  try {
    db.exec(`BEGIN;
      CREATE TEMP TABLE copied AS SELECT * FROM versions;
      DELETE FROM versions;
      INSERT INTO versions SELECT * FROM copied ORDER BY id;
      COMMIT;`);
  } finally {
    db.close();
  }
}

describe("SiteFileWriter", () => {
  it("stores an import beside an open store, which reads it, and the file still opens", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    const writer = SiteFileWriter.open(path);

    const [hash = ""] = writer.putAll([{ asset: asset("shop") }]);
    // The same bytes again: one blob, a second asset naming it.
    expect(writer.putAll([{ asset: asset("again") }])).toEqual([hash]);
    writer.close();

    expect(hash).toBe(sha(photo));
    expect(store.readAsset("shop")).toEqual({
      mediaId: "shop",
      hash,
      mime: "image/jpeg",
      width: 10,
      height: 8,
      originalName: "shop.jpg",
    });
    store.close();
    // The fingerprint matches the rows: the file opens, not as corrupt.
    const reopened = ProjectStore.open(path);
    try {
      expect(new Uint8Array(reopened.readBlob(hash)?.data ?? [])).toEqual(photo);
      expect(reopened.listAssets().map((each) => each.mediaId)).toEqual(["again", "shop"]);
    } finally {
      reopened.close();
    }
  });

  it("stores several imports in one transaction, in their order, all or none (#1852)", () => {
    const path = createProject();
    const other = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 9]);
    const writer = SiteFileWriter.open(path);
    const before = readFileSync(path);

    // The second asset's width isn't an integer, which the STRICT table refuses: nothing is stored.
    expect(() =>
      writer.putAll([{ asset: asset("shop") }, { asset: { ...asset("oven"), width: 1.5 } }]),
    ).toThrow();
    expect(readFileSync(path)).toEqual(before);

    const hashes = writer.putAll([
      { asset: { ...asset("oven"), data: other, mime: "image/png" } },
      { asset: asset("shop"), hash: sha(photo) },
    ]);
    writer.close();

    expect(hashes).toEqual([sha(other), sha(photo)]);
    const store = ProjectStore.open(path);
    try {
      expect(store.listAssets().map((each) => [each.mediaId, each.hash])).toEqual([
        ["oven", sha(other)],
        ["shop", sha(photo)],
      ]);
    } finally {
      store.close();
    }
    // In the order given: the blobs' rows, as a new site's images are listed by its manifest.
    const order = rowsOf(path, "SELECT hash FROM blobs WHERE hash IN (?, ?) ORDER BY rowid", [
      sha(other),
      sha(photo),
    ]);
    expect(order).toEqual([[sha(other)], [sha(photo)]]);
  });

  it("leaves an import nothing in the site names to garbage collection", () => {
    const path = createProject();
    const writer = SiteFileWriter.open(path);
    const [hash = ""] = writer.putAll([{ asset: asset("shop") }]);
    writer.close();

    const store = ProjectStore.open(path);
    try {
      expect(collectGarbageAt(path).blobs).toBe(1);
      expect(store.hasBlob(hash)).toBe(false);
      expect(store.readAsset("shop")).toBeUndefined();
    } finally {
      store.close();
    }
  });

  it("stores files all or none, the first as a Media item's asset when asked", () => {
    const path = createProject();
    const writer = SiteFileWriter.open(path);
    const code = new TextEncoder().encode("window.x = 1;");

    const hashes = writer.putBlobs(
      [
        { data: photo, mime: "image/jpeg" },
        { data: code, mime: "text/javascript" },
      ],
      { mediaId: "pasted", width: 10, height: 8, originalName: "shop.jpg" },
    );
    // Bytes the file has already, with no asset: kept as they are.
    expect(writer.putBlobs([{ data: code, mime: "text/javascript" }])).toEqual([sha(code)]);
    // A blob that can't be stored stores none of the others.
    expect(() =>
      writer.putBlobs([
        { data: new Uint8Array([5]), mime: "image/png" },
        { data: undefined as unknown as Uint8Array, mime: "image/png" },
      ]),
    ).toThrow();
    // Bytes that aren't the ones expected: nothing stored, not even the item's asset (#664).
    expect(() =>
      writer.putBlobs(
        [
          { data: new Uint8Array([6]), mime: "image/png", hash: sha(photo) },
          { data: new Uint8Array([7]), mime: "image/png" },
        ],
        { mediaId: "wrong", originalName: "wrong.png" },
      ),
    ).toThrow(expect.objectContaining({ name: "StoreWriteError", code: "bytes-mismatch" }));
    expect(writer.putBlobs([{ data: photo, mime: "image/jpeg", hash: sha(photo) }])).toEqual([
      sha(photo),
    ]);
    writer.close();

    expect(hashes).toEqual([sha(photo), sha(code)]);
    const store = ProjectStore.open(path);
    try {
      expect(store.readAsset("pasted")).toMatchObject({ hash: sha(photo), mime: "image/jpeg" });
      expect(store.readBlob(sha(code))?.mime).toBe("text/javascript");
      expect(store.hasBlob(sha(new Uint8Array([5])))).toBe(false);
      expect(store.readAsset("wrong")).toBeUndefined();
      expect(store.hasBlob(sha(new Uint8Array([7])))).toBe(false);
    } finally {
      store.close();
    }
  });

  it("cleans up as the site closes: garbage goes, and the file shrinks once enough is free", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    const kept = store.putBlob(photo, "image/jpeg");
    store.commit([{ type: "put", id: "page:home", kind: "page", content: { image: kept } }]);
    // Garbage: a large image nothing names any more, and a small one.
    store.putBlob(new Uint8Array(8 * 1024 * 1024).fill(3), "image/png");
    store.putBlob(new Uint8Array([4]), "image/png");
    store.close();
    const before = statSync(path).size;

    const writer = SiteFileWriter.open(path);
    expect(writer.cleanUp()).toEqual({
      blobs: 2,
      bytes: 8 * 1024 * 1024 + 1,
      assets: 0,
      vacuumed: true,
      freedBytes: expect.any(Number),
    });
    writer.close();

    expect(statSync(path).size).toBeLessThan(before / 4);
    const reopened = ProjectStore.open(path);
    try {
      expect(reopened.hasBlob(kept)).toBe(true);
      expect(reopened.readDocument("page:home")?.content).toEqual({ image: kept });
    } finally {
      reopened.close();
    }
  });

  it("writes nothing when there is nothing to clean up, nor enough free to give back", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    store.putBlob(new Uint8Array([4]), "image/png");
    store.close();
    const writer = SiteFileWriter.open(path);
    // A little garbage: removed, but too little freed to rewrite the file for.
    expect(writer.cleanUp()).toMatchObject({ blobs: 1, vacuumed: false });
    const before = readFileSync(path);

    expect(writer.cleanUp()).toEqual({
      blobs: 0,
      bytes: 0,
      assets: 0,
      vacuumed: false,
      freedBytes: 0,
    });
    writer.close();

    expect(readFileSync(path).equals(before)).toBe(true);
  });

  it("leaves an unedited file as it was, however much of it is free (#661, #664)", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    store.putBlob(new Uint8Array(8 * 1024 * 1024).fill(3), "image/png");
    // Collected at an earlier close, which left the space free.
    expect(collectGarbageAt(path).blobs).toBe(1);
    store.close();
    const before = readFileSync(path);
    const modified = statSync(path).mtimeMs;

    const writer = SiteFileWriter.open(path);
    expect(writer.cleanUp()).toEqual({
      blobs: 0,
      bytes: 0,
      assets: 0,
      vacuumed: false,
      freedBytes: 0,
    });
    writer.close();

    expect(readFileSync(path).equals(before)).toBe(true);
    expect(statSync(path).mtimeMs).toBe(modified);
  });

  it("gives back space an earlier clean-up left free at the next close after an edit (#2247)", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    store.putBlob(new Uint8Array(8 * 1024 * 1024).fill(3), "image/png");
    // A clean-up stopped after its collection, before its VACUUM: the space left free.
    expect(collectGarbageAt(path).blobs).toBe(1);
    store.close();
    const before = statSync(path).size;

    const writer = SiteFileWriter.open(path);
    expect(writer.cleanUp({ edited: true })).toMatchObject({ blobs: 0, vacuumed: true });
    writer.close();

    expect(statSync(path).size).toBeLessThan(before / 4);
    ProjectStore.open(path).close();
  });

  it("tells what Clean up would give back, keeping what it's asked to, and writes nothing (#2247)", () => {
    const path = createProject();
    const stored = ProjectStore.open(path);
    const kept = stored.putBlob(new Uint8Array(1024 * 1024).fill(1), "image/png");
    stored.putBlob(new Uint8Array(8 * 1024 * 1024).fill(2), "image/png");
    stored.close();
    // Left from before this opening, as a close cut short leaves it.
    const store = ProjectStore.open(path);
    const before = readFileSync(path);
    const modified = statSync(path).mtimeMs;

    const all = store.reclaimable();
    const keeping = store.reclaimable([kept]);
    // A dry run: the file is as it was, byte for byte, and its time too.
    expect(readFileSync(path).equals(before)).toBe(true);
    expect(statSync(path).mtimeMs).toBe(modified);
    expect(all.bytes - keeping.bytes).toBe(1024 * 1024);
    expect(keeping.bytes).toBeGreaterThanOrEqual(8 * 1024 * 1024);
    expect(keeping.fileBytes).toBe(statSync(path).size);
    // Writes still go through once it's done, and this sitting's leftovers aren't counted.
    store.putBlob(new Uint8Array(2 * 1024 * 1024).fill(9), "image/png");
    expect(store.reclaimable([kept]).bytes).toBe(keeping.bytes);
    store.close();

    // What Clean up then gives back, keeping the same, is about what it said.
    const writer = SiteFileWriter.open(path);
    const { freedBytes } = writer.cleanUp({ keep: [kept], vacuum: "always" });
    writer.close();
    expect(freedBytes).toBeGreaterThan(keeping.bytes * 0.9);
  });

  it("counts from where Clean up left the file, whose VACUUM may number blobs afresh (#2247)", () => {
    const path = createProject();
    const stored = ProjectStore.open(path);
    for (let index = 0; index < 4; index += 1) {
      stored.putBlob(new Uint8Array(2 * 1024 * 1024).fill(index + 1), "image/png");
    }
    stored.close();
    const store = ProjectStore.open(path);
    expect(store.reclaimable().bytes).toBeGreaterThanOrEqual(8 * 1024 * 1024);

    // Version History's Clean up, on the writer's connection beside the open store.
    const writer = SiteFileWriter.open(path);
    writer.cleanUp({ vacuum: "always" });
    writer.close();
    store.noteCleanedUp();
    // What this sitting leaves after it is its own, which the close gives back.
    store.putBlob(new Uint8Array(6 * 1024 * 1024).fill(9), "image/png");
    expect(store.reclaimable().bytes).toBeLessThan(1024 * 1024);
    store.close();
  });

  it("is worth giving back from 4 MB and a quarter of the file, for the close and the notice (#2247)", () => {
    const mb = 1024 * 1024;
    expect(worthGivingBack(4 * mb, 16 * mb)).toBe(true);
    expect(worthGivingBack(4 * mb - 1, 8 * mb)).toBe(false);
    expect(worthGivingBack(5 * mb, 21 * mb)).toBe(false);
  });

  it("leaves a file too large to rewrite quickly for Version History's Clean up (#664)", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    const kept = store.putBlob(new Uint8Array(17 * 1024 * 1024).fill(1), "image/png");
    store.commit([{ type: "put", id: "page:home", kind: "page", content: { image: kept } }]);
    store.putBlob(new Uint8Array(24 * 1024 * 1024).fill(2), "image/png");
    store.close();

    const writer = SiteFileWriter.open(path);
    // Garbage goes, but a VACUUM of what's kept could outlast the time a clean-up is given.
    expect(writer.cleanUp()).toMatchObject({ blobs: 1, vacuumed: false });
    writer.close();
  });

  it("keeps what it's asked to while the site is open, with its Media item (4.6)", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    // An image deleted from the page this session, which Undo can bring back, and real garbage.
    const { hash: undoable } = store.putAsset({
      mediaId: "shop",
      data: photo,
      mime: "image/jpeg",
      originalName: "shop.jpg",
    });
    const garbage = store.putBlob(new Uint8Array([4]), "image/png");
    store.close();

    const writer = SiteFileWriter.open(path);
    expect(writer.cleanUp({ keep: [undoable] })).toMatchObject({ blobs: 1, assets: 0 });
    writer.close();

    const reopened = ProjectStore.open(path);
    try {
      expect(reopened.hasBlob(undoable)).toBe(true);
      expect(reopened.readAsset("shop")).toMatchObject({ hash: undoable });
      expect(reopened.hasBlob(garbage)).toBe(false);
    } finally {
      reopened.close();
    }
  });

  it("gives every free byte back for Version History's Clean up, however large the file (4.6)", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    const kept = store.putBlob(new Uint8Array(17 * 1024 * 1024).fill(1), "image/png");
    store.commit([{ type: "put", id: "page:home", kind: "page", content: { image: kept } }]);
    store.putBlob(new Uint8Array(24 * 1024 * 1024).fill(2), "image/png");
    store.close();
    const before = statSync(path).size;

    const writer = SiteFileWriter.open(path);
    const report = writer.cleanUp({ vacuum: "always" });
    writer.close();

    expect(report).toMatchObject({ blobs: 1, vacuumed: true });
    expect(report.freedBytes).toBeGreaterThan(20 * 1024 * 1024);
    expect(statSync(path).size).toBeLessThan(before - 20 * 1024 * 1024);
    // Freed already, nothing's left to give back: the file isn't written again.
    const again = SiteFileWriter.open(path);
    const unchanged = readFileSync(path);
    expect(again.cleanUp({ vacuum: "always" })).toMatchObject({ vacuumed: false, freedBytes: 0 });
    again.close();
    expect(readFileSync(path).equals(unchanged)).toBe(true);
  });

  it("opens only a Webforge project", () => {
    const path = join(tempDir(), "other.db");
    writeFileSync(path, "");

    expect(() => SiteFileWriter.open(path)).toThrow(ProjectFileError);
    expect(() => SiteFileWriter.open(join(tempDir(), "missing.wforge"))).toThrow();
  });

  it("writes only blobs and assets, which every format keeps the same way (#1992)", () => {
    const path = createProject();
    const store = ProjectStore.open(path);
    store.saveSite(testSite());
    store.saveVersion("First", "manual");
    store.writeMeta("editorMode", "content");
    store.close();
    // Versions with their rowids, which order Version History (#2205); the others have none.
    const rowsOfOthers = () => [
      rowsOf(path, "SELECT * FROM meta ORDER BY key"),
      rowsOf(path, "SELECT * FROM documents ORDER BY id"),
      rowsOf(path, "SELECT rowid, * FROM versions ORDER BY rowid"),
    ];
    const others = rowsOfOthers();

    const writer = SiteFileWriter.open(path);
    writer.putAll([{ asset: asset("shop") }]);
    writer.putBlobs([{ data: new Uint8Array([9, 9]), mime: "image/png" }], {
      mediaId: "pasted",
      originalName: "pasted.png",
    });
    writer.cleanUp({ vacuum: "always" });
    writer.close();

    expect(rowsOfOthers()).toEqual(others);
    // The file still opens: the fingerprint `stamped` recorded matches its rows.
    expect(() => ProjectStore.open(path).close()).not.toThrow();
  });
  // Version History's order, the live site's versions and pruning all rest on `versions`' implicit
  // rowid, which SQLite says a VACUUM may change in a table without an INTEGER PRIMARY KEY. The
  // bundled SQLite keeps them; this fails on an upgrade that doesn't, and the fix is then an
  // explicit order (a `seq` column, with a format step). A failure on the rowids alone, with the
  // list, the live site's versions and pruning unchanged, is harmless: say, rowids renumbered in
  // their own order, which closes the gaps. Then only the rowids' check needs changing.
  it("keeps the versions' order through a clean-up's VACUUM (#2205)", () => {
    const path = projectWithVersions();
    const before = versionOrder(path);

    const writer = SiteFileWriter.open(path);
    expect(writer.cleanUp({ vacuum: "always" })).toMatchObject({ blobs: 1, vacuumed: true });
    writer.close();

    expect(before.listed.map(({ id }) => id)).toEqual(["v4", "v7", "v2", "v1", "v3", "v6"]);
    expect(before.listed.filter(({ liveSite }) => liveSite).map(({ id }) => id)).toEqual(["v1"]);
    expect(before.pruned).toEqual(["v4", "v7", "v2", "v1"]);
    expect(versionOrder(path)).toEqual(before);
  });

  it("tells renumbered versions apart, so the test above can fail (#2205)", () => {
    const path = projectWithVersions();
    const before = versionOrder(path);

    renumberInKeyOrder(path);
    const after = versionOrder(path);

    // The same versions, each check finding the change on its own.
    expect(after.listed.map(({ id }) => id).sort()).toEqual(
      before.listed.map(({ id }) => id).sort(),
    );
    expect(after.listed.map(({ id }) => id)).not.toEqual(before.listed.map(({ id }) => id));
    expect(after.listed.filter(({ liveSite }) => liveSite).map(({ id }) => id)).toEqual(["v3"]);
    expect([...after.pruned].sort()).not.toEqual([...before.pruned].sort());
    expect(after.rowids).not.toEqual(before.rowids);
  });
});
