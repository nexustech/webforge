import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import type Database from "better-sqlite3";
import { describe, expect, it, vi } from "vitest";
import { ProjectStore, SiteFileWriter, VacuumFailedError } from "../src/index.js";

// A VACUUM that fails as a full disk makes it fail, after the clean-up's collection has committed
// (#2255): every connection's `exec("VACUUM")` throws while `failing` is set.
let failing = false;
vi.mock("../src/connection.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/connection.js")>();
  return {
    ...real,
    connect: (...args: Parameters<typeof real.connect>): Database.Database => {
      const db = real.connect(...args);
      return new Proxy(db, {
        get(target, key) {
          if (key === "exec") {
            return (sql: string) => {
              if (failing && sql === "VACUUM") throw new Error("database or disk is full");
              return target.exec(sql);
            };
          }
          const value: unknown = Reflect.get(target, key, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    },
  };
});

const tempDir = tempDirFactory();

describe("a clean-up whose VACUUM fails (#2255)", () => {
  it("says the collection committed, which removed what it collected", () => {
    const path = join(tempDir(), "site.wforge");
    ProjectStore.create(path, { name: "Full disk" }).close();
    const store = ProjectStore.open(path);
    const garbage = store.putBlob(new Uint8Array(8 * 1024 * 1024).fill(3), "image/png");
    store.close();

    const writer = SiteFileWriter.open(path);
    failing = true;
    try {
      expect(() => writer.cleanUp({ vacuum: "always" })).toThrow(VacuumFailedError);
    } finally {
      failing = false;
      writer.close();
    }

    const reopened = ProjectStore.open(path);
    expect(reopened.hasBlob(garbage)).toBe(false);
    reopened.close();
  });
});
