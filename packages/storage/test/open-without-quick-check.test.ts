import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { testSite } from "@webforge/model/testing";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import Database from "better-sqlite3";
import { describe, expect, it, vi } from "vitest";
import { ProjectStore } from "../src/index.js";

const tempDir = tempDirFactory();

/** A whole site's file. */
function siteFile(): string {
  const path = join(tempDir(), "Bakery.wforge");
  const store = ProjectStore.create(path, { name: "Bakery" });
  store.saveSite(testSite());
  store.close();
  return path;
}

/**
 * The jobs that may leave the check out, by their method in the storage writer's `writer-jobs.ts`:
 * `readVersion` reads, in a thread, the file of the site main has open, which main checked as it
 * opened it; `checkSite` checks a backup (#3164), which is checked whole if it's restored and opened.
 */
const JOBS = ["readVersion", "checkSite"];

describe("ProjectStore.openWithoutQuickCheck (#2751)", () => {
  it("leaves out SQLite's check of the whole file, and only reads", () => {
    const path = siteFile();
    const pragma = vi.spyOn(Database.prototype, "pragma");
    const checks = () => pragma.mock.calls.filter(([source]) => source === "quick_check");
    try {
      ProjectStore.open(path, { readOnly: true }).close();
      expect(checks()).toHaveLength(1);
      pragma.mockClear();

      const store = ProjectStore.openWithoutQuickCheck(path);
      try {
        expect(checks()).toEqual([]);
        expect(store.info.readOnly).toBe(true);
        expect(store.readSite().settings.general.name).toBe(testSite().settings.general.name);
      } finally {
        store.close();
      }
    } finally {
      pragma.mockRestore();
    }
  });

  it("still refuses a file whose content isn't whole", () => {
    const path = siteFile();
    const db = new Database(path);
    db.prepare("DELETE FROM documents WHERE kind = 'page'").run();
    db.close();

    expect(() => ProjectStore.openWithoutQuickCheck(path)).toThrow("parts of two commits");
  });

  it("is used only by the jobs that may leave the check out", () => {
    const root = fileURLToPath(new URL("../../../", import.meta.url));
    const sources = ["apps", "packages"].flatMap((group) =>
      readdirSync(join(root, group)).flatMap((name) => {
        const src = join(root, group, name, "src");
        try {
          return readdirSync(src, { recursive: true, encoding: "utf8" })
            .filter((file) => /(?<!\.test|\.test-helper|\.stories)\.tsx?$/.test(file))
            .map((file) => join(src, file));
        } catch {
          return [];
        }
      }),
    );
    const uses = sources.flatMap((file) => {
      const text = readFileSync(file, "utf8");
      return [...text.matchAll(/ProjectStore\.openWithoutQuickCheck|openWithoutQuickCheck\(/g)]
        .filter(({ index }) => !/static $|`$/.test(text.slice(0, index)))
        .map(({ index }) => {
          // The method it's in: the last one that starts before it.
          const methods = [...text.slice(0, index).matchAll(/^ {4}(?:async )?(\w+)\(/gm)];
          const job = methods.at(-1)?.[1];
          return file.endsWith("writer-jobs.ts") ? job : file.slice(root.length);
        });
    });

    expect(uses).toEqual(JOBS);
  });
});
