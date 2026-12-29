import { createHash } from "node:crypto";
import { join } from "node:path";
import { scaledTestTimeout, tempDirFactory } from "@webforge/test-utils/vitest";
import Database from "better-sqlite3";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type DocumentChange, ProjectFileError, ProjectStore } from "../src/index.js";
import { collectGarbageAt } from "./support/collect-garbage.js";

const tempDir = tempDirFactory();

function newStore(): { store: ProjectStore; path: string } {
  const path = join(tempDir(), "site.wforge");
  return { store: ProjectStore.create(path, { name: "Rosa's Bakery" }), path };
}

const sha = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
const bytes = (...values: number[]) => new Uint8Array(values);

/** The site's media document as the editor stores it: metadata naming each original's hash. */
function mediaDocument(hashes: readonly string[]): DocumentChange {
  return {
    type: "put",
    id: "media",
    kind: "media",
    content: Object.fromEntries(hashes.map((hash, index) => [`m${index}`, { hash }])),
  };
}

describe("ProjectStore assets", () => {
  it("stores an import's original bytes unmodified and records its facts", () => {
    const { store, path } = newStore();
    const photo = bytes(0xff, 0xd8, 0xff, 0xe0, 1, 2, 3);

    const asset = store.putAsset({
      mediaId: "shop",
      data: photo,
      mime: "image/jpeg",
      width: 1600,
      height: 1000,
      originalName: "shop.jpg",
    });
    store.close();

    expect(asset.hash).toBe(sha(photo));
    const reopened = ProjectStore.open(path);
    expect(reopened.readAsset("shop")).toEqual({
      mediaId: "shop",
      hash: sha(photo),
      mime: "image/jpeg",
      width: 1600,
      height: 1000,
      originalName: "shop.jpg",
    });
    expect(Array.from(reopened.readBlob(asset.hash)?.data ?? [])).toEqual(Array.from(photo));
    expect(reopened.readAsset("other")).toBeUndefined();
    reopened.close();
  });

  it("shares the blob of identical imports and points a replaced item at its new file", () => {
    const { store } = newStore();
    const first = bytes(1, 2, 3);
    const second = bytes(4, 5, 6);

    store.putAsset({ mediaId: "a", data: first, mime: "application/pdf", originalName: "a.pdf" });
    store.putAsset({ mediaId: "b", data: first, mime: "application/pdf", originalName: "b.pdf" });
    store.putAsset({ mediaId: "a", data: second, mime: "application/pdf", originalName: "c.pdf" });

    expect(store.listAssets()).toEqual([
      expect.objectContaining({ mediaId: "a", hash: sha(second), originalName: "c.pdf" }),
      {
        mediaId: "b",
        hash: sha(first),
        mime: "application/pdf",
        width: undefined,
        height: undefined,
        originalName: "b.pdf",
      },
    ]);
    store.close();
  });
});

describe("garbage collection (blob-reach's collectGarbage, run by SiteFileWriter.cleanUp)", () => {
  it("removes blobs and assets nothing refers to, and keeps the rest", () => {
    const { store, path } = newStore();
    const used = store.putAsset({
      mediaId: "used",
      data: bytes(1),
      mime: "image/png",
      originalName: "a.png",
    });
    const old = store.putAsset({
      mediaId: "old",
      data: bytes(2),
      mime: "image/png",
      originalName: "b.png",
    });
    const unused = store.putAsset({
      mediaId: "gone",
      data: bytes(3, 3),
      mime: "image/png",
      originalName: "c.png",
    });
    // A version still shows `old`; the working copy only `used`.
    store.commit([mediaDocument([used.hash, old.hash])]);
    store.saveVersion("Before redesign", "manual");
    store.commit([mediaDocument([used.hash])]);

    const report = collectGarbageAt(path);

    expect(report).toEqual({ blobs: 1, bytes: 2, assets: 1 });
    expect(store.readBlob(unused.hash)).toBeUndefined();
    expect(store.readAsset("gone")).toBeUndefined();
    expect(store.readBlob(used.hash)).toBeDefined();
    expect(store.readBlob(old.hash)).toBeDefined();
    // The documents' own blobs, current and versioned, survive too.
    expect(store.readDocument("media")?.content).toEqual({ m0: { hash: used.hash } });
    const [version] = store.listVersions();
    expect(store.readVersion(version?.id ?? "")?.[0]?.content).toEqual({
      m0: { hash: used.hash },
      m1: { hash: old.hash },
    });
    expect(collectGarbageAt(path)).toEqual({ blobs: 0, bytes: 0, assets: 0 });
    store.close();
    const reopened = ProjectStore.open(path);
    expect(reopened.listAssets().map((asset) => asset.mediaId)).toEqual(["old", "used"]);
    reopened.close();
  });

  // 25 stores, each committing and saving versions with an fsync: under 3 s on the developer's
  // computer and on CI's Linux and macOS runners, but about 15–28 s on its Windows runners, whose
  // disks are slow and uneven, and past the 30 s default on a busy one. Three times the slowest
  // seen still catches a collector that has become many times slower.
  it(
    "never removes a blob the working copy or a version refers to",
    () => {
      fc.assert(
        fc.property(
          fc.array(fc.uint8Array({ minLength: 1, maxLength: 4 }), { minLength: 1, maxLength: 8 }),
          fc.array(fc.array(fc.nat(), { maxLength: 4 }), { maxLength: 4 }),
          fc.array(fc.nat(), { maxLength: 4 }),
          (files, versions, current) => {
            const { store, path } = newStore();
            const hashes = files.map(
              (data, index) =>
                store.putAsset({
                  mediaId: `m${index}`,
                  data,
                  mime: "image/png",
                  originalName: "x.png",
                }).hash,
            );
            const pick = (indexes: readonly number[]) =>
              indexes.map((index) => hashes[index % hashes.length] ?? "");
            const referenced = new Set(pick(current));
            for (const version of versions) {
              store.commit([mediaDocument(pick(version))]);
              store.saveVersion("auto", "daily");
              for (const hash of pick(version)) referenced.add(hash);
            }
            store.commit([mediaDocument(pick(current))]);

            collectGarbageAt(path);

            for (const hash of new Set(hashes)) {
              expect(store.readBlob(hash) !== undefined).toBe(referenced.has(hash));
            }
            expect(store.listAssets().every((asset) => referenced.has(asset.hash))).toBe(true);
            store.close();
          },
        ),
        { numRuns: 25 },
      );
    },
    scaledTestTimeout(90_000),
  );

  it("keeps a blob a document names in any spelling: escaped, or as a key", () => {
    const { store, path } = newStore();
    const [escaped, key, unused] = [1, 2, 3].map(
      (value) =>
        store.putAsset({
          mediaId: `m${value}`,
          data: bytes(value),
          mime: "image/png",
          originalName: "x.png",
        }).hash,
    );
    store.close();
    // Written as another tool could: `JSON.stringify` never escapes a hash's letters or digits.
    const spelt = [...(escaped ?? "")]
      .map((char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`)
      .join("");
    const text = `{"m1":{"hash":"${spelt}"},"${key}":1}`;
    const data = Buffer.from(text);
    const db = new Database(path);
    db.prepare("INSERT INTO blobs VALUES (?, 'application/json', ?, ?)").run(
      sha(data),
      data.length,
      data,
    );
    db.prepare("INSERT INTO documents VALUES ('media', 'media', ?)").run(sha(data));
    // No fingerprint, as from a tool that doesn't keep one: the rows changed behind the header's.
    db.pragma("user_version = 0");
    db.close();

    const reopened = ProjectStore.open(path);
    expect(collectGarbageAt(path)).toEqual({ blobs: 1, bytes: 1, assets: 1 });
    expect(reopened.listAssets().map((asset) => asset.hash)).toEqual([escaped, key]);
    expect(reopened.hasBlob(unused ?? "")).toBe(false);
    reopened.close();
  });

  it("removes nothing when a version's manifest is damaged: the project doesn't even open", () => {
    const { store, path } = newStore();
    const asset = store.putAsset({
      mediaId: "a",
      data: bytes(9),
      mime: "image/png",
      originalName: "a.png",
    });
    store.saveVersion("One", "manual");
    store.close();
    const db = new Database(path);
    db.prepare("UPDATE versions SET manifest = '{'").run();
    db.close();

    expect(() => ProjectStore.open(path)).toThrow(ProjectFileError);
    const check = new Database(path, { readonly: true });
    expect(check.prepare("SELECT 1 FROM blobs WHERE hash = ?").get(asset.hash)).toBeDefined();
    check.close();
  });
});
