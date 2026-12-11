import { existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

// Watched, to see how the folders are removed (#1353); each call still goes to Node's own.
const removed = vi.hoisted(() => ({ options: [] as unknown[] }));
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    rmSync: (
      path: Parameters<typeof actual.rmSync>[0],
      options: Parameters<typeof actual.rmSync>[1],
    ) => {
      removed.options.push(options);
      actual.rmSync(path, options);
    },
  };
});

const { TEST_DIR_REMOVAL, tempDirFactory, tempDirForFile } = await import("./temp-dir.js");

describe("tempDirFactory", () => {
  const tempDir = tempDirFactory("webforge-temp-dir-test-");
  let previous = "";

  it("creates a new directory with the prefix", () => {
    previous = tempDir();

    expect(existsSync(previous)).toBe(true);
    expect(previous).toContain("webforge-temp-dir-test-");
  });

  it("deletes the directories of the previous test, trying again as Windows may refuse a moment (#1353)", () => {
    expect(existsSync(previous)).toBe(false);
    expect(removed.options).toEqual([TEST_DIR_REMOVAL]);
    expect(TEST_DIR_REMOVAL).toMatchObject({ recursive: true, force: true });
    expect(TEST_DIR_REMOVAL.maxRetries).toBeGreaterThan(0);
    expect(TEST_DIR_REMOVAL.retryDelay).toBeGreaterThan(0);
  });
});

describe("tempDirFactory's order (#1977)", () => {
  const tempDir = tempDirFactory("webforge-temp-dir-order-");
  let dir = "";
  let previous = "";
  // Registered after the factory, as a file's own clean-up is: it runs first, with the folder still
  // there (a write into a removed folder would throw), as a store must close before its folder goes.
  afterEach(() => {
    if (dir === "") return;
    writeFileSync(join(dir, "closed-last.txt"), "closed");
    previous = dir;
    dir = "";
  });

  it("removes a folder after the file's own after-hooks", () => {
    dir = tempDir();
  });

  it("and the folder is gone once they have run", () => {
    expect(previous).not.toBe("");
    expect(existsSync(previous)).toBe(false);
  });
});

describe("tempDirForFile (#1977)", () => {
  const shared = tempDirForFile("webforge-temp-dir-file-");
  afterAll(() => {
    // Registered after it: still there when this runs, as a fixture's own clean-up needs it.
    expect(existsSync(shared)).toBe(true);
  });

  it("is one folder for every test in the describe", () => {
    writeFileSync(join(shared, "first.txt"), "1");
    expect(existsSync(shared)).toBe(true);
  });

  it("keeps what an earlier test left in it", () => {
    expect(existsSync(join(shared, "first.txt"))).toBe(true);
  });
});

/** Linux's unit test jobs in CI, which keep tests' temporary files in memory (`ci.yml`). */
const linuxCi = process.env.CI === "true" && process.env.RUNNER_OS === "Linux";

describe("where tests' temporary folders are (#2316)", () => {
  it.runIf(linuxCi)("are in memory on Linux CI, where the runner's disk can stall on fsync", () => {
    expect(tmpdir().startsWith("/dev/shm/")).toBe(true);
  });
});
