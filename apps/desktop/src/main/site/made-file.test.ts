import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileIdentity } from "@webforge/storage";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { expect, it } from "vitest";
import { beforeMaking } from "./made-file.js";

const tempDir = tempDirFactory("webforge-made-file-");

it("removes the new file where none was, as nothing of the person's was there", () => {
  const path = join(tempDir(), "Bakery.wforge");
  const making = beforeMaking(path);
  writeFileSync(path, "made");
  making.placed(fileIdentity(path));

  expect(making.failed()).toEqual({ status: "failed", reason: "not-made" });
  expect(existsSync(path)).toBe(false);
});

it("leaves a file it didn't put there, which came where none was", () => {
  const path = join(tempDir(), "Bakery.wforge");
  const making = beforeMaking(path);
  writeFileSync(path, "from another computer");

  expect(making.failed()).toEqual({ status: "failed", reason: "not-made" });
  expect(readFileSync(path, "utf8")).toBe("from another computer");
});

it.each(["swapped for another", "that can't be told apart"])(
  "leaves the file at its path, and names it, when it's one %s",
  (how) => {
    const dir = tempDir();
    const path = join(dir, "Bakery.wforge");
    const making = beforeMaking(path);
    writeFileSync(path, "made");
    making.placed(how === "swapped for another" ? fileIdentity(path) : undefined);
    const other = join(dir, "other");
    writeFileSync(other, "from another computer");
    renameSync(other, path);

    expect(making.failed()).toMatchObject({ made: { fileName: "Bakery.wforge" } });
    expect(readFileSync(path, "utf8")).toBe("from another computer");
  },
);

it("leaves the person's own file when the new one never took its place", () => {
  const path = join(tempDir(), "Bakery.wforge");
  writeFileSync(path, "theirs");

  expect(beforeMaking(path).failed()).toEqual({ status: "failed", reason: "not-made" });
  expect(readFileSync(path, "utf8")).toBe("theirs");
});

it("keeps a new file that replaced the person's, and names it and its folder", () => {
  const dir = tempDir();
  const path = join(dir, "Bakery.wforge");
  writeFileSync(path, "theirs");
  const making = beforeMaking(path);
  writeFileSync(path, "the new site's own file");
  making.placed(fileIdentity(path));

  expect(making.failed()).toEqual({
    status: "failed",
    reason: "not-made",
    made: { fileName: "Bakery.wforge", folder: basename(dir) },
  });
  expect(existsSync(path)).toBe(true);
});
