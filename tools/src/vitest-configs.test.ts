import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const repo = resolve(import.meta.dirname, "../..");

/** The workspaces the root `vitest.config.ts` runs as projects: every app and package, and tools. */
const workspaces = [
  ...["apps", "packages"].flatMap((group) =>
    readdirSync(join(repo, group), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(join(repo, group, entry.name, "src")))
      .map((entry) => `${group}/${entry.name}`),
  ),
  "tools",
];

describe("the workspaces' Vitest configs (ADR 0014, #1505)", () => {
  it("give every workspace the timeouts scaled to the run's workers", () => {
    // Without a config of its own, a workspace runs on Vitest's fixed 5 s, which a loaded run
    // outlasts (#1505).
    const unscaled = workspaces.filter((workspace) => {
      const config = join(repo, workspace, "vitest.config.ts");
      return !existsSync(config) || !readFileSync(config, "utf8").includes("...SCALED_TIMEOUTS");
    });
    expect(workspaces.length).toBeGreaterThan(15);
    expect(unscaled).toEqual([]);
  });
});
