import { copyFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createSite } from "@webforge/model";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { expect, it } from "vitest";
import { buildSiteFile } from "../src/create-project.js";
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

it("is told of a new site once it's at its path, before it opens", () => {
  const made = join(tempDir(), "made.wforge");
  const told: FileIdentity[] = [];

  ProjectStore.create(made, { name: "Made", placed: (file) => told.push(file) }).close();

  expect(told).toEqual([fileIdentity(made)]);
  expect(told[0]).toBeDefined();
});

it("is answered by a build of a whole site's file (#2751)", () => {
  const made = join(tempDir(), "made.wforge");
  const site = createSite({ name: "A", language: "en", homeTitle: "Home", notFoundTitle: "Oops" });

  const file = buildSiteFile(made, "Made", { assets: [], site });

  expect(file).toBeDefined();
  expect(file).toBe(fileIdentity(made));
});
