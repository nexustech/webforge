import { copyFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { expect, it } from "vitest";
import { type FileIdentity, fileIdentity } from "../src/file-identity.js";
import { ProjectStore } from "../src/project-store.js";

const tempDir = tempDirFactory("webforge-file-identity-");

it("is kept by a rename, and no other file's, the same bytes or not (#3162)", () => {
  const dir = tempDir();
  const [made, moved] = [join(dir, "made"), join(dir, "moved")];
  writeFileSync(made, "a site");
  const identity = fileIdentity(made);
  expect(identity).toMatch(/^\d+:\d+:6:\d+$/);

  renameSync(made, moved);
  expect(fileIdentity(moved)).toBe(identity);

  copyFileSync(moved, made);
  expect(fileIdentity(made)).not.toBe(identity);
});

it("can't be told of no file, or where any part of it is 0", () => {
  const path = join(tempDir(), "empty");
  expect(fileIdentity(path)).toBeUndefined();
  writeFileSync(path, "");
  expect(fileIdentity(path)).toBeUndefined();
});

it("is told of a new site once it's at its path, before it opens, made or filled", () => {
  const dir = tempDir();
  const told: FileIdentity[] = [];
  const placed = (file: FileIdentity) => void told.push(file);

  const made = join(dir, "made.wforge");
  ProjectStore.create(made, { name: "Made", placed }).close();
  expect(told).toEqual([fileIdentity(made)]);

  const filled = join(dir, "filled.wforge");
  const staged = ProjectStore.stage(filled, { name: "Filled", placed });
  expect(told).toHaveLength(1);
  staged.place().close();
  expect(told[1]).toBe(fileIdentity(filled));
  expect(told[1]).toBeDefined();
});
