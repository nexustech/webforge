import { readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { type CreateProjectStep, type CreateStepTimer, ProjectStore } from "../src/index.js";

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
    writeFileSync(join(dir, `.Salon.wforge.${uuid}.tmp`), "another site's");
    writeFileSync(join(dir, ".Bakery.wforge.notes.tmp"), "someone's notes");

    ProjectStore.create(join(dir, "Bakery.wforge"), { name: "Bakery" }).close();

    expect(leftovers(dir).toSorted()).toEqual([
      ".Bakery.wforge.notes.tmp",
      `.Salon.wforge.${uuid}.tmp`,
    ]);
  });
});
