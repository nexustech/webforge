// The texts TypeScript needs to check a site's own component (#2167, ADR 0028 point 8): JavaScript's
// own library, React's types and `@webforge/component`'s contract. The app's build gathers them
// (apps/desktop/electron.vite.config.ts) into the type check's code, so the check reads nothing from
// the disk, and knows no file but these.
//
// A text that refers to one that isn't here fails the build: TypeScript would say nothing, take what
// it didn't find as `any`, and call sound components wrong.
//
// This file has no relative imports so Node can run it directly with type stripping.

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, posix } from "node:path";

/** The texts by the path TypeScript knows each by, and what the names in them lead to. */
type TypeFiles = {
  readonly files: Readonly<Record<string, string>>;
  /** For each file that imports: the path of each module it names. */
  readonly links: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** The path of each module a component may import. */
  readonly modules: Readonly<Record<string, string>>;
};

/** What {@link gatherTypeFiles} gives: the texts, and where each was read, for the notices. */
export type GatheredTypeFiles = { readonly types: TypeFiles; readonly sources: readonly string[] };

/** The part of TypeScript's API that says what a text refers to. */
type PreProcess = {
  preProcessFile(
    text: string,
  ): Record<
    "importedFiles" | "referencedFiles" | "libReferenceDirectives" | "typeReferenceDirectives",
    readonly { readonly fileName: string }[]
  >;
};

/** A package's texts: what its paths start with here, and its folder on the disk. */
type TypePackage = { readonly at: string; readonly dir: string };

/** Where the texts come from. */
export type TypeSources = {
  /** TypeScript's own library: `lib.*.d.ts`. */
  readonly lib: string;
  /** The packages the texts import, by name; `types` is the file the name alone leads to. */
  readonly packages: Readonly<Record<string, TypePackage & { readonly types: string }>>;
  /** What a component may import: a package's name, or one and a file in it. */
  readonly modules: readonly string[];
  readonly preProcess: PreProcess["preProcessFile"];
};

/** The library a component is checked with: the newest, as the view that runs it has. */
const LIBRARY = "lib.esnext.d.ts";

/** Reads the texts from `sources`, each with all it refers to. Throws for one that isn't there. */
export function readTypeFiles({
  lib,
  packages,
  modules,
  preProcess,
}: TypeSources): GatheredTypeFiles {
  const files = new Map<string, string>();
  const links = new Map<string, Record<string, string>>();
  const sources: string[] = [];

  const places = [{ at: "/lib", dir: lib }, ...Object.values(packages)];
  const onDisk = (path: string): string => {
    const place = places.find(({ at }) => path.startsWith(`${at}/`));
    if (place === undefined) throw new Error(`${path} is in none of the type check's packages`);
    return join(place.dir, path.slice(place.at.length + 1));
  };

  /** The path of the module `name`, as the file `from` imports it, or a component. */
  const pathOf = (name: string, from?: string): string => {
    if (name.startsWith(".") && from !== undefined) {
      const path = posix.join(posix.dirname(from), name);
      // `./` and `.` are the folder's own index.
      if (/\/$|^\.\.?$/.test(name)) return posix.join(path, "index.d.ts");
      return path.endsWith(".d.ts") ? path : `${path}.d.ts`;
    }
    const [inPackage] = Object.entries(packages).filter(
      ([each]) => name === each || name.startsWith(`${each}/`),
    );
    if (inPackage === undefined) {
      throw new Error(`${from ?? "A component"} imports ${name}, which the type check hasn't got`);
    }
    const [each, { at, types }] = inPackage;
    return name === each ? `${at}/${types}` : `${at}${name.slice(each.length)}.d.ts`;
  };

  const read = (path: string, from: string): void => {
    if (files.has(path)) return;
    const source = onDisk(path);
    let text: string;
    try {
      text = readFileSync(source, "utf8");
    } catch {
      throw new Error(`${from} refers to ${path}, which isn't there`);
    }
    files.set(path, text);
    sources.push(source);
    const refers = preProcess(text);
    for (const { fileName } of refers.libReferenceDirectives) {
      read(`/lib/lib.${fileName.toLowerCase()}.d.ts`, path);
    }
    for (const { fileName } of refers.referencedFiles) {
      read(posix.join(posix.dirname(path), fileName), path);
    }
    const [types] = refers.typeReferenceDirectives;
    if (types !== undefined) {
      throw new Error(
        `${path} refers to the types of ${types.fileName}: add them to type-files.ts`,
      );
    }
    for (const { fileName } of refers.importedFiles) {
      const imported = pathOf(fileName, path);
      links.set(path, { ...links.get(path), [fileName]: imported });
      read(imported, path);
    }
  };

  read(`/lib/${LIBRARY}`, "The type check");
  const offered = modules.map((name) => [name, pathOf(name)] as const);
  for (const [name, path] of offered) read(path, name);
  return {
    types: {
      files: Object.fromEntries(files),
      links: Object.fromEntries(links),
      modules: Object.fromEntries(offered),
    },
    sources,
  };
}

/** {@link readTypeFiles}, from the repository at `root`'s own packages. */
export function gatherTypeFiles(root: string): GatheredTypeFiles {
  const pipeline = createRequire(join(root, "packages/pipeline/package.json"));
  const component = createRequire(join(root, "packages/component/package.json"));
  const react = component.resolve("@types/react/package.json");
  const csstype = createRequire(react).resolve("csstype/package.json");
  const { preProcessFile } = pipeline("typescript6") as PreProcess;
  return readTypeFiles({
    lib: dirname(pipeline.resolve("typescript6")),
    packages: {
      react: { at: "/react", dir: dirname(react), types: "index.d.ts" },
      csstype: { at: "/csstype", dir: dirname(csstype), types: "index.d.ts" },
      "@webforge/component": {
        at: "/component",
        dir: join(root, "packages/component/src"),
        types: "contract.d.ts",
      },
    },
    modules: ["react", "react/jsx-runtime", "@webforge/component"],
    preProcess: preProcessFile,
  });
}
