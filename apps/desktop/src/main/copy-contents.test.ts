import { chmodSync, linkSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it, vi } from "vitest";
import { copyContents } from "./copy-contents.js";

// Each write takes 3 MB at most, as the system may take part of what it's given.
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return {
    ...fs,
    writeSync: (fd: number, bytes: Buffer, offset: number, length: number) =>
      fs.writeSync(fd, bytes, offset, Math.min(length, 3 * 1024 * 1024)),
  };
});

const tempDir = tempDirFactory("webforge-copy-contents-");

describe("copyContents (#2468)", () => {
  it("copies a file longer than one read whole, when each write takes only part", () => {
    const dir = tempDir();
    // No two parts alike, so one written twice or left out shows.
    const bytes = Buffer.alloc(8 * 1024 * 1024 + 3);
    for (let at = 0; at + 4 <= bytes.length; at += 4) bytes.writeUInt32LE(at, at);
    writeFileSync(join(dir, "from"), bytes);

    copyContents(join(dir, "from"), join(dir, "to"));

    expect(readFileSync(join(dir, "to")).equals(bytes)).toBe(true);
  });

  it("refuses a file that's there, itself by a link included, and leaves it whole", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "from"), "Bakery");
    linkSync(join(dir, "from"), join(dir, "link"));

    expect(() => copyContents(join(dir, "from"), join(dir, "from"))).toThrow("EEXIST");
    expect(() => copyContents(join(dir, "from"), join(dir, "link"))).toThrow("EEXIST");

    expect(readFileSync(join(dir, "from"), "utf8")).toBe("Bakery");
  });

  it("copies an empty file, and leaves a protected one's protection behind", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "from"), "");
    chmodSync(join(dir, "from"), 0o444);

    copyContents(join(dir, "from"), join(dir, "to"));

    expect(readFileSync(join(dir, "to"))).toHaveLength(0);
    expect(statSync(join(dir, "to")).mode & 0o200).toBe(0o200);
  });
});
