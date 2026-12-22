import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { testSite } from "@webforge/model/testing";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import {
  buildSiteFile,
  type CreateProjectStep,
  type CreateStepTimer,
  ProjectStore,
} from "../src/index.js";

// A new site's file is built with no journal and one flush (#1625, ADR 0003's one exception): the
// temporary file nothing else opens, deleted on any failure, flushed once before its rename.

const tempDir = tempDirFactory("webforge-create-one-flush-");

/** A timer that runs each step, then does `after` once `step` has run, as if it had failed or been looked at there. */
function at(step: CreateProjectStep, after: () => void): CreateStepTimer {
  return (name, run) => {
    const result = run();
    if (name === step) after();
    return result;
  };
}

const leftovers = (dir: string) => readdirSync(dir).filter((name) => name !== "Bakery.wforge");

describe("ProjectStore.create's one flush (#1625)", () => {
  it("makes no journal beside the file while it's built", () => {
    const dir = tempDir();
    let built: string[] = [];

    ProjectStore.create(join(dir, "Bakery.wforge"), {
      name: "Bakery",
      timed: at("make the file", () => {
        built = readdirSync(dir);
      }),
    }).close();

    // The temporary file, alone: no `-journal` was made, nor left.
    expect(built).toHaveLength(1);
    expect(built[0]).toMatch(/^\.Bakery\.wforge\.[0-9a-f-]{36}\.tmp$/);
    expect(readdirSync(dir)).toEqual(["Bakery.wforge"]);
  });

  it.each(["make the file", "flush the new file"] as const)(
    "deletes the temporary file when it fails after %s, and makes no site",
    (step) => {
      const dir = tempDir();
      const failing = at(step, () => {
        throw new Error("The disk went away");
      });

      expect(() =>
        ProjectStore.create(join(dir, "Bakery.wforge"), { name: "Bakery", timed: failing }),
      ).toThrow("The disk went away");

      expect(readdirSync(dir)).toEqual([]);
    },
  );

  it("writes with the rollback journal and full syncs once made: neither setting is kept", () => {
    const path = join(tempDir(), "Bakery.wforge");
    ProjectStore.create(path, { name: "Bakery" }).close();

    // A plain connection, with SQLite's defaults: what the file itself says.
    const db = new Database(path);
    try {
      expect(db.pragma("journal_mode", { simple: true })).toBe("delete");
      expect(db.pragma("synchronous", { simple: true })).toBe(2);
    } finally {
      db.close();
    }
    // And the store writes to it as to any site: a change lands, with no side files left.
    const store = ProjectStore.open(path);
    let hash: string;
    try {
      hash = store.putBlob(new TextEncoder().encode("%PDF-1.7 price list"), "application/pdf");
    } finally {
      store.close();
    }
    expect(readdirSync(dirname(path))).toEqual(["Bakery.wforge"]);
    const reopened = ProjectStore.open(path);
    try {
      expect(reopened.hasBlob(hash)).toBe(true);
    } finally {
      reopened.close();
    }
  });

  it("deletes a file a create of the same site left behind, and nothing else", () => {
    const dir = tempDir();
    const uuid = "0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d";
    // Left by a create that stopped before its rename; another site's; and not one of ours.
    writeFileSync(join(dir, `.Bakery.wforge.${uuid}.tmp`), "half a file");
    // And the journal a fill of it may have left (#1870).
    writeFileSync(join(dir, `.Bakery.wforge.${uuid}.tmp-journal`), "its journal");
    writeFileSync(join(dir, `.Salon.wforge.${uuid}.tmp`), "another site's");
    writeFileSync(join(dir, `.Salon.wforge.${uuid}.tmp-journal`), "another site's journal");
    writeFileSync(join(dir, ".Bakery.wforge.notes.tmp"), "someone's notes");

    ProjectStore.create(join(dir, "Bakery.wforge"), { name: "Bakery" }).close();

    expect(leftovers(dir).toSorted()).toEqual([
      ".Bakery.wforge.notes.tmp",
      `.Salon.wforge.${uuid}.tmp`,
      `.Salon.wforge.${uuid}.tmp-journal`,
    ]);
  });
});

describe("ProjectStore.stage: a new site filled before it's placed (#1870)", () => {
  /** A site at `path` with a page's worth of content, as a person's site would have. */
  function existingSite(path: string): Buffer {
    const store = ProjectStore.create(path, { name: "Old" });
    store.putBlob(new Uint8Array([1, 2, 3]), "image/png");
    store.close();
    return readFileSync(path);
  }

  it("fills under a temporary name, and places it over the old file only when asked", () => {
    const dir = tempDir();
    const path = join(dir, "Bakery.wforge");
    const old = existingSite(path);

    const staged = ProjectStore.stage(path, { name: "Bakery" });
    expect(staged.tempPath).toMatch(/[\\/]\.Bakery\.wforge\.[0-9a-f-]{36}\.tmp$/);
    staged.store.putBlob(new Uint8Array([9, 9]), "image/png");
    // Until it's placed, the old file is as it was.
    expect(readFileSync(path)).toEqual(old);

    const placed = staged.place();
    try {
      expect(placed.info.name).toBe("Bakery");
    } finally {
      placed.close();
    }
    expect(readdirSync(dir)).toEqual(["Bakery.wforge"]);
  });

  it("leaves the old file as it was, and no temporary file, when it's discarded", () => {
    const dir = tempDir();
    const path = join(dir, "Bakery.wforge");
    const old = existingSite(path);

    const staged = ProjectStore.stage(path, { name: "Bakery" });
    staged.store.putBlob(new Uint8Array([9, 9]), "image/png");
    staged.discard();

    expect(readFileSync(path)).toEqual(old);
    expect(readdirSync(dir)).toEqual(["Bakery.wforge"]);
  });

  it("refuses to place a file with a journal beside it: another connection is still open", () => {
    const dir = tempDir();
    const path = join(dir, "Bakery.wforge");
    const old = existingSite(path);
    const staged = ProjectStore.stage(path, { name: "Bakery" });
    writeFileSync(`${staged.tempPath}-journal`, "a writer's journal");

    expect(() => staged.place()).toThrow(
      expect.objectContaining({ name: "StoreWriteError", code: "unfinished-file" }),
    );
    expect(readFileSync(path)).toEqual(old);
    staged.discard();
    expect(readdirSync(dir)).toEqual(["Bakery.wforge"]);
  });

  it("leaves what's at the path when the move fails, and the temporary file goes on discard", () => {
    const dir = tempDir();
    // A folder with something in it, which no file can be renamed over.
    const path = join(dir, "Bakery.wforge");
    mkdirSync(path);
    writeFileSync(join(path, "keep.txt"), "kept");

    const staged = ProjectStore.stage(path, { name: "Bakery" });
    expect(() => staged.place()).toThrow();
    staged.discard();

    expect(readFileSync(join(path, "keep.txt"), "utf8")).toBe("kept");
    expect(readdirSync(dir)).toEqual(["Bakery.wforge"]);
  });
});

describe("buildSiteFile: a New Site file built whole, off main (#2614, ADR 0029)", () => {
  const site = testSite();
  const photo = {
    mediaId: "photo",
    data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]),
    mime: "image/png",
    width: 4,
    height: 3,
    originalName: "shop.png",
  };
  const content = { assets: [{ asset: photo }], site };

  /** Every row of every table, but a new file's random id and the time it was made, and its stamp. */
  function contentOf(path: string) {
    const db = new Database(path, { readonly: true });
    try {
      const rows = (sql: string) => db.prepare(sql).raw().all();
      return {
        blobs: rows("SELECT hash, mime, size, data FROM blobs ORDER BY rowid"),
        assets: rows("SELECT * FROM assets ORDER BY media_id"),
        documents: rows("SELECT id, kind, blob_hash FROM documents ORDER BY id"),
        versions: rows("SELECT * FROM versions"),
        meta: rows(
          "SELECT key, value FROM meta WHERE key NOT IN ('project_id', 'created_at') ORDER BY key",
        ),
        stamp: db.pragma("user_version", { simple: true }),
        applicationId: db.pragma("application_id", { simple: true }),
      };
    } finally {
      db.close();
    }
  }

  it("makes the file staging it, putting its asset and saving its site made, row for row", () => {
    const dir = tempDir();
    const staged = ProjectStore.stage(join(dir, "Old.wforge"), { name: "Bakery" });
    staged.store.putAsset(photo);
    staged.store.saveSite(site);
    staged.place().close();

    buildSiteFile(join(dir, "Bakery.wforge"), "Bakery", content);

    expect(contentOf(join(dir, "Bakery.wforge"))).toEqual(contentOf(join(dir, "Old.wforge")));
    const store = ProjectStore.open(join(dir, "Bakery.wforge"));
    try {
      expect(store.readSite()).toEqual(site);
      expect(store.info.name).toBe("Bakery");
    } finally {
      store.close();
    }
  });

  it("builds in one transaction with no journal, then flushes once and moves it into place", () => {
    const dir = tempDir();
    const steps: string[] = [];
    let duringSave: string[] = [];
    const timed: CreateStepTimer = (step, run) => {
      const result = run();
      steps.push(step);
      if (step === "save the site") duringSave = readdirSync(dir);
      return result;
    };

    buildSiteFile(join(dir, "Bakery.wforge"), "Bakery", content, timed);

    expect(steps).toEqual([
      "make the file",
      "store the images",
      "save the site",
      "flush the new file",
      "move into place",
    ]);
    // The temporary file, alone: no `-journal` was made, nor left.
    expect(duringSave).toHaveLength(1);
    expect(duringSave[0]).toMatch(/^\.Bakery\.wforge\.[0-9a-f-]{36}\.tmp$/);
    expect(readdirSync(dir)).toEqual(["Bakery.wforge"]);
  });

  it.each(["make the file", "store the images", "save the site", "flush the new file"] as const)(
    "leaves a file at the path as it was, and no temporary file, when %s fails",
    (step) => {
      const dir = tempDir();
      const path = join(dir, "Bakery.wforge");
      const old = ProjectStore.create(path, { name: "Old" });
      old.putBlob(new Uint8Array([1, 2, 3]), "image/png");
      old.close();
      const before = readFileSync(path);

      expect(() =>
        buildSiteFile(
          path,
          "Bakery",
          content,
          at(step, () => {
            throw new Error("The disk went away");
          }),
        ),
      ).toThrow("The disk went away");

      expect(readdirSync(dir)).toEqual(["Bakery.wforge"]);
      expect(readFileSync(path)).toEqual(before);
    },
  );

  it("leaves what's at the path, and no temporary file, when the move fails", () => {
    const dir = tempDir();
    // A folder with something in it, which no file can be renamed over.
    const path = join(dir, "Bakery.wforge");
    mkdirSync(path);
    writeFileSync(join(path, "keep.txt"), "kept");

    expect(() => buildSiteFile(path, "Bakery", content)).toThrow();

    expect(readFileSync(join(path, "keep.txt"), "utf8")).toBe("kept");
    expect(readdirSync(dir)).toEqual(["Bakery.wforge"]);
  });

  it("writes with the rollback journal and full syncs once made, as every site does", () => {
    const path = join(tempDir(), "Bakery.wforge");
    buildSiteFile(path, "Bakery", content);

    const db = new Database(path);
    try {
      expect(db.pragma("journal_mode", { simple: true })).toBe("delete");
      expect(db.pragma("synchronous", { simple: true })).toBe(2);
    } finally {
      db.close();
    }
  });
});
