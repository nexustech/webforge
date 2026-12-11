import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDirForFile } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import {
  moduleShape,
  type StartBundleLimits,
  startBundleFaults,
  walkStaticImports,
} from "./start-bundle-imports.js";

const root = fileURLToPath(new URL("../..", import.meta.url));

/**
 * The start screen's first bundle (#2008, #896): what its entry keeps, followed by name.
 * - Refused: the component catalogue's data, which Diagnostics' dialog loads only when it opens.
 * - JSON: none over 20 KB, but recipes.json (22.6 KB). quick-start.ts keeps recipes.ts, which
 *   imports it; the bundler leaves it out at the level of statements, which the walk doesn't see.
 * - The total: 1,601,316 bytes of Webforge's own source on 11 Dec 2026 (the walk keeps 51 KB the
 *   bundler leaves out), with about 10% to grow.
 */
const LIMITS: StartBundleLimits & { readonly knownJson: readonly string[] } = {
  refused: ["packages/site-components/src/catalogue-data", "@puckeditor/", "@tiptap/"],
  jsonBytes: 20_000,
  knownJson: ["packages/templates/src/recipes.json"],
  totalBytes: 1_760_000,
};

describe("the start screen's first bundle (#2008)", () => {
  it("takes nothing refused, no large data, and stays within its budget", () => {
    const reached = walkStaticImports(root, ["apps/desktop/src/renderer/main.tsx"]).filter(
      (each) => !LIMITS.knownJson.includes(each.id),
    );
    expect(startBundleFaults(reached, LIMITS)).toEqual([]);
  });
});

describe("a module's shape", () => {
  it("leaves out types and import()", () => {
    const shape = moduleShape(
      [
        'import type { A } from "./a.js";',
        'import { type B, type C } from "./b.js";',
        'import { type D, e } from "./d.js";',
        'import f, * as g from "./f.js";',
        'import "./side.js";',
        'export type { H } from "./h.js";',
        'const lazy = () => import("./lazy.js");',
      ].join("\n"),
      false,
    );
    expect(shape.imports).toEqual([
      { from: "./d.js", names: new Set(["e"]) },
      { from: "./f.js", names: "all" },
      { from: "./side.js", names: new Set() },
    ]);
    expect(shape.reexports.size).toBe(0);
  });

  it("knows what it declares, re-exports by name, and passes on with export *", () => {
    const shape = moduleShape(
      [
        "export const one = 1, two = 2;",
        "export function three() {}",
        "export class Four {}",
        "export enum Five { A }",
        "export default 6;",
        "const seven = 7; export { seven as eight };",
        'export { nine as ten, type Eleven } from "./nine.js";',
        'export * as twelve from "./twelve.js";',
        'export * from "./rest.js";',
        "export type Thirteen = number;",
      ].join("\n"),
      false,
    );
    expect([...shape.declares].sort()).toEqual(
      ["Five", "Four", "default", "eight", "one", "three", "two"].sort(),
    );
    expect([...shape.reexports]).toEqual([
      ["ten", { from: "./nine.js", name: "nine" }],
      ["twelve", { from: "./twelve.js", name: "all" }],
    ]);
    expect(shape.stars).toEqual(["./rest.js"]);
  });
});

describe("walking a bundle by name", () => {
  /** A tree of modules under a folder of its own, each file's source as given. */
  function tree(files: Record<string, string>): string {
    const folder = tempDirForFile("start-bundle-");
    for (const [file, source] of Object.entries(files)) {
      const path = join(folder, "apps/desktop/src", file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, source);
    }
    return folder;
  }
  const ids = (folder: string) =>
    walkStaticImports(folder, ["apps/desktop/src/entry.ts"])
      .map((each) => each.id.replace("apps/desktop/src/", ""))
      .sort();

  it("keeps what an index re-exports only when it's used, and data a kept module imports", () => {
    const folder = tree({
      "entry.ts": 'import { light } from "./area/index.js";\nlight();',
      "area/index.ts":
        'export { light } from "./light.js";\nexport { heavy } from "./heavy.js";\nexport * from "./rest.js";',
      "area/light.ts": 'import { names } from "./names.js";\nexport const light = () => names;',
      "area/names.ts":
        'import data from "./names.json" with { type: "json" };\nexport const names = data;',
      "area/names.json": "{}",
      "area/heavy.ts":
        'import big from "./big.json" with { type: "json" };\nexport const heavy = big;',
      "area/big.json": "{}",
      "area/rest.ts": "export const rest = 1;",
    });
    expect(ids(folder)).toEqual(
      ["area/light.ts", "area/names.json", "area/names.ts", "entry.ts"].sort(),
    );
  });

  it("follows export * for a name it doesn't re-export by name, and leaves out import()", () => {
    const folder = tree({
      "entry.ts":
        'import { rest } from "./area/index.js";\nconst later = () => import("./later.js");',
      "area/index.ts": 'export * from "./rest.js";',
      "area/rest.ts": "export const rest = 1;",
      "later.ts": "export const later = 1;",
    });
    expect(ids(folder)).toEqual(["area/rest.ts", "entry.ts"]);
  });

  it("says the path to what it refuses, large data, and a total over the budget", () => {
    const reached = [
      { id: "entry.ts", bytes: 10, path: ["entry.ts"] },
      { id: "big.json", bytes: 30, path: ["entry.ts", "big.json"] },
      { id: "@puckeditor/core", bytes: 0, path: ["entry.ts", "@puckeditor/core"] },
    ];
    expect(
      startBundleFaults(reached, { refused: ["@puckeditor/"], jsonBytes: 20, totalBytes: 35 }),
    ).toEqual([
      "JSON of 30 bytes, over 20: entry.ts → big.json",
      "refused: entry.ts → @puckeditor/core",
      "40 bytes of source in all, over the budget of 35",
    ]);
  });
});
