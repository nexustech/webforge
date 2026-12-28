import { chmodSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { copyContents } from "./copy-contents.js";

const tempDir = tempDirFactory("webforge-copy-contents-");

describe("copyContents (#2468)", () => {
  it("copies a file longer than one read whole, over what was there", () => {
    const dir = tempDir();
    const bytes = Buffer.alloc(8 * 1024 * 1024 + 3, "Bakery");
    writeFileSync(join(dir, "from"), bytes);
    writeFileSync(join(dir, "to"), Buffer.alloc(bytes.length + 10, "old"));

    copyContents(join(dir, "from"), join(dir, "to"));

    expect(readFileSync(join(dir, "to")).equals(bytes)).toBe(true);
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
