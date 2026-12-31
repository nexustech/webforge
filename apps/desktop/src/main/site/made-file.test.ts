import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { expect, it } from "vitest";
import { beforeMaking } from "./made-file.js";

const tempDir = tempDirFactory("webforge-made-file-");

it("removes the new file where none was, as nothing of the person's was there", () => {
  const path = join(tempDir(), "Bakery.wforge");
  const notMade = beforeMaking(path);
  writeFileSync(path, "made, and won't open");

  expect(notMade()).toEqual({ status: "failed", reason: "not-made" });
  expect(existsSync(path)).toBe(false);
});

it("leaves the person's own file when the new one never took its place", () => {
  const path = join(tempDir(), "Bakery.wforge");
  writeFileSync(path, "theirs");

  expect(beforeMaking(path)()).toEqual({ status: "failed", reason: "not-made" });
  expect(readFileSync(path, "utf8")).toBe("theirs");
});

it("keeps a new file that replaced the person's, and names it and its folder", () => {
  const dir = tempDir();
  const path = join(dir, "Bakery.wforge");
  writeFileSync(path, "theirs");
  const notMade = beforeMaking(path);
  writeFileSync(path, "the new site's own file");

  expect(notMade()).toEqual({
    status: "failed",
    reason: "not-made",
    made: { fileName: "Bakery.wforge", folder: basename(dir) },
  });
  expect(existsSync(path)).toBe(true);
});
