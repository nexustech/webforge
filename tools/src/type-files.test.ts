import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { gatherTypeFiles, readTypeFiles, type TypeSources } from "./type-files.js";

const tempDir = tempDirFactory("webforge-type-files-");

const all = (text: string, pattern: RegExp) =>
  Array.from(text.matchAll(pattern), ([, fileName = ""]) => ({ fileName }));

/** What TypeScript says a text refers to, as far as these tests' texts go. */
const preProcess: TypeSources["preProcess"] = (text) => ({
  importedFiles: all(text, /from "(.+?)"/g),
  referencedFiles: all(text, /<reference path="(.+?)"/g),
  libReferenceDirectives: all(text, /<reference lib="(.+?)"/g),
  typeReferenceDirectives: all(text, /<reference types="(.+?)"/g),
});

/** Reads `files`, by their paths, where `a` is the one package and `a` and `a/more` can be imported. */
function read(files: Record<string, string>) {
  const root = tempDir();
  const texts = { "lib/lib.esnext.d.ts": "", "a/index.d.ts": "", "a/more.d.ts": "", ...files };
  for (const [path, text] of Object.entries(texts)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return readTypeFiles({
    lib: join(root, "lib"),
    packages: { a: { at: "/a", dir: join(root, "a"), types: "index.d.ts" } },
    modules: ["a", "a/more"],
    preProcess,
  }).types;
}

describe("the type check's texts (#2167)", () => {
  it("are each with all it refers to, and where each name leads", () => {
    const { files, links, modules } = read({
      "lib/lib.esnext.d.ts": '/// <reference lib="ES5" />',
      "lib/lib.es5.d.ts": "five",
      "a/index.d.ts": '/// <reference path="global.d.ts" />\nimport x from "./sub/x";',
      "a/global.d.ts": "",
      "a/sub/x.d.ts": 'import y from "../y.d.ts"; import a from "a";',
      "a/y.d.ts": "",
      "a/more.d.ts": 'import a from "./";',
    });
    expect(Object.keys(files).toSorted()).toEqual([
      "/a/global.d.ts",
      "/a/index.d.ts",
      "/a/more.d.ts",
      "/a/sub/x.d.ts",
      "/a/y.d.ts",
      "/lib/lib.es5.d.ts",
      "/lib/lib.esnext.d.ts",
    ]);
    expect(files["/lib/lib.es5.d.ts"]).toBe("five");
    expect(links).toEqual({
      "/a/index.d.ts": { "./sub/x": "/a/sub/x.d.ts" },
      "/a/sub/x.d.ts": { "../y.d.ts": "/a/y.d.ts", a: "/a/index.d.ts" },
      "/a/more.d.ts": { "./": "/a/index.d.ts" },
    });
    expect(modules).toEqual({ a: "/a/index.d.ts", "a/more": "/a/more.d.ts" });
  });

  it.each([
    ["a library", '/// <reference lib="dom" />', "/lib/lib.dom.d.ts, which isn't there"],
    ["a file", '/// <reference path="gone.d.ts" />', "/a/gone.d.ts, which isn't there"],
    ["a module's file", 'import x from "./gone";', "/a/gone.d.ts, which isn't there"],
    ["a file outside its package", 'import x from "../b";', "in none of the type check's packages"],
    ["a package", 'import x from "csstype";', "/a/index.d.ts imports csstype"],
    ["a package's types", '/// <reference types="node" />', "the types of node"],
  ])("fail the build without %s one of them needs", (_, text, message) => {
    expect(() => read({ "a/index.d.ts": text })).toThrow(message);
  });

  it("are React's, the contract's and JavaScript's own, and nothing of a browser's", () => {
    const { types, sources } = gatherTypeFiles(join(import.meta.dirname, "../.."));
    const paths = Object.keys(types.files);
    expect(paths.filter((path) => !path.startsWith("/lib/")).toSorted()).toEqual([
      "/component/contract.d.ts",
      "/csstype/index.d.ts",
      "/react/global.d.ts",
      "/react/index.d.ts",
      "/react/jsx-runtime.d.ts",
    ]);
    expect(paths).toContain("/lib/lib.es5.d.ts");
    expect(paths.filter((path) => /lib\.(dom|webworker)/.test(path))).toEqual([]);
    expect(sources).toHaveLength(paths.length);
  });
});
