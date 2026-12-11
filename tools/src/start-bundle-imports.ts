// #2008: what the start screen's first bundle takes, followed through its static imports by name.
// The start screen draws without the editor's code (#896), and a module it registers can still
// bring something large with it: Diagnostics' names brought the whole component catalogue (274 KB
// of source) until its dialog loaded when first opened. dependency-cruiser's reachability rules
// follow `import()`, `import type` and every re-export of an index, so they can't tell that apart.
//
// This follows what the bundler keeps. Webforge's own modules are side-effect free
// (bundle-side-effects.ts), so the bundler keeps one only when something it declares is used: an
// import asks a module for the names it imports; `export … from` and `export * from` pass names on
// without keeping the module; a module that declares a name asked of it (or is asked for all of
// them, or has side effects) is kept, and then everything it imports is asked for in turn. At the
// level of modules, not statements, so it can keep more than the bundler, never less. Relative
// imports and `@webforge/*` (by each package's `exports`) are followed; a package from npm is a
// leaf, named by its specifier.

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { type ModuleExportName, type ModuleItem, parseSync } from "@swc/core";
import { moduleSideEffects } from "./bundle-side-effects.js";

/** What a module is asked for: some of its names, or all of them (`* as`, or the entry). */
type Asked = ReadonlySet<string> | "all";

/** An import a module makes: from where, and which names. */
type Import = { readonly from: string; readonly names: Asked };

/** What a module offers and needs, from its source. */
export type ModuleShape = {
  /** What it imports, but for types; `import "…"` asks for no names. */
  readonly imports: readonly Import[];
  /** The names it declares itself, `default` among them. */
  readonly declares: ReadonlySet<string>;
  /** `export { inner as outer } from "…"`: each outer name, where from and as what. */
  readonly reexports: ReadonlyMap<string, { readonly from: string; readonly name: string | "all" }>;
  /** `export * from "…"`: where names it doesn't declare or re-export by name may come from. */
  readonly stars: readonly string[];
};

const nameOf = (name: ModuleExportName) => name.value;

/** What `items` (a module's statements) import, declare and re-export, types left out. */
function shapeOf(items: readonly ModuleItem[]): ModuleShape {
  const imports: Import[] = [];
  const declares = new Set<string>();
  const reexports = new Map<string, { from: string; name: string | "all" }>();
  const stars: string[] = [];
  for (const item of items) {
    switch (item.type) {
      case "ImportDeclaration": {
        if (item.typeOnly) break;
        const names = new Set<string>();
        let all = false;
        let values = 0;
        for (const each of item.specifiers) {
          if (each.type === "ImportSpecifier") {
            if (each.isTypeOnly) continue;
            names.add(nameOf(each.imported ?? each.local));
          } else if (each.type === "ImportDefaultSpecifier") {
            names.add("default");
          } else {
            all = true;
          }
          values += 1;
        }
        // Every specifier a type: compiled away.
        if (item.specifiers.length > 0 && values === 0) break;
        imports.push({ from: item.source.value, names: all ? "all" : names });
        break;
      }
      case "ExportAllDeclaration":
        // swc doesn't mark `export type * from`: taken as values, which keeps more, never less.
        stars.push(item.source.value);
        break;
      case "ExportNamedDeclaration": {
        if (item.typeOnly) break;
        // A local `export { … }` has no source: swc gives it null.
        const from = item.source?.value;
        for (const each of item.specifiers) {
          if (each.type === "ExportSpecifier") {
            if (each.isTypeOnly) continue;
            const outer = nameOf(each.exported ?? each.orig);
            if (from === undefined) declares.add(outer);
            else reexports.set(outer, { from, name: nameOf(each.orig) });
          } else if (each.type === "ExportNamespaceSpecifier" && from !== undefined) {
            reexports.set(nameOf(each.name), { from, name: "all" });
          } else if (each.type === "ExportDefaultSpecifier") {
            declares.add(each.exported.value);
          }
        }
        break;
      }
      case "ExportDeclaration": {
        const declared = item.declaration;
        if (declared.type === "FunctionDeclaration" || declared.type === "ClassDeclaration") {
          declares.add(declared.identifier.value);
        } else if (declared.type === "VariableDeclaration") {
          for (const each of declared.declarations) {
            if (each.id.type === "Identifier") declares.add(each.id.value);
          }
        } else if (declared.type === "TsEnumDeclaration") {
          declares.add(declared.id.value);
        }
        break;
      }
      case "ExportDefaultDeclaration":
      case "ExportDefaultExpression":
        declares.add("default");
        break;
      default:
        break;
    }
  }
  return { imports, declares, reexports, stars };
}

/** What `source` imports, declares and re-exports, types left out; `import()` isn't an import. */
export function moduleShape(source: string, tsx: boolean): ModuleShape {
  return shapeOf(parseSync(source, { syntax: "typescript", tsx }).body);
}

/** The file a relative specifier names: `./x.js` is `x.ts` or `x.tsx`, as TypeScript reads it. */
function fileOf(from: string, specifier: string): string | undefined {
  const base = resolve(dirname(from), specifier);
  const stem = base.replace(/\.(js|jsx|mjs)$/, "");
  for (const candidate of [
    base,
    `${stem}.ts`,
    `${stem}.tsx`,
    join(base, "index.ts"),
    join(base, "index.tsx"),
  ]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return undefined;
}

/** The file a `@webforge/<name>[/sub]` specifier names, by its package's `exports`. */
function packageFileOf(root: string, specifier: string): string | undefined {
  const match = /^@webforge\/([^/]+)(\/.*)?$/.exec(specifier);
  if (match === null) return undefined;
  const folder = join(root, "packages", match[1] ?? "");
  const manifest = join(folder, "package.json");
  if (!existsSync(manifest)) return undefined;
  const { exports } = JSON.parse(readFileSync(manifest, "utf8")) as { exports?: unknown };
  const key = `.${match[2] ?? ""}`;
  const entry =
    typeof exports === "string" && key === "."
      ? exports
      : typeof exports === "object" && exports !== null
        ? (exports as Record<string, unknown>)[key]
        : undefined;
  const target =
    typeof entry === "string"
      ? entry
      : typeof entry === "object" && entry !== null
        ? ((entry as Record<string, unknown>).import ?? (entry as Record<string, unknown>).default)
        : undefined;
  return typeof target === "string" ? join(folder, target) : undefined;
}

/** A module the walk kept, by the path it was first kept on. */
export type Reached = {
  /** The repository-relative path of one of Webforge's modules, or an npm specifier. */
  readonly id: string;
  /** Its size in bytes, for one of Webforge's own files; 0 for an npm package. */
  readonly bytes: number;
  /** The modules it was reached through, the entry first. */
  readonly path: readonly string[];
};

/** Every module `entries` keep in their bundle, each once, by the first path found. */
export function walkStaticImports(root: string, entries: readonly string[]): Reached[] {
  const shapes = new Map<string, ModuleShape>();
  const shape = (file: string) => {
    let found = shapes.get(file);
    if (found === undefined) {
      found = moduleShape(readFileSync(file, "utf8"), file.endsWith(".tsx"));
      shapes.set(file, found);
    }
    return found;
  };
  const kept = new Map<string, Reached>();
  // What each module has been asked for already, so it's asked for each name once.
  const asked = new Map<string, Set<string> | "all">();
  const idOf = (file: string) => relative(root, file).replaceAll("\\", "/");
  const queue: { file: string; names: Asked; path: readonly string[] }[] = entries.map((entry) => ({
    file: resolve(root, entry),
    names: "all",
    path: [],
  }));
  const keep = (file: string, path: readonly string[]) => {
    const id = idOf(file);
    if (kept.has(id)) return false;
    kept.set(id, { id, bytes: statSync(file).size, path: [...path, id] });
    return true;
  };
  const askFor = (from: string, specifier: string, names: Asked, path: readonly string[]) => {
    const file = specifier.startsWith(".")
      ? fileOf(from, specifier)
      : packageFileOf(root, specifier);
    if (file !== undefined) {
      queue.push({ file, names, path });
    } else if (!specifier.startsWith(".") && !kept.has(specifier)) {
      kept.set(specifier, { id: specifier, bytes: 0, path: [...path, specifier] });
    }
  };
  while (queue.length > 0) {
    const next = queue.shift();
    if (next === undefined) break;
    const { file, path } = next;
    const id = idOf(file);
    // Only the names not asked for before.
    const before = asked.get(id);
    if (before === "all") continue;
    const names: Asked =
      next.names === "all"
        ? "all"
        : new Set([...next.names].filter((name) => before === undefined || !before.has(name)));
    if (names !== "all" && names.size === 0 && before !== undefined) continue;
    asked.set(id, names === "all" ? "all" : new Set([...(before ?? []), ...names]));
    if (!/\.(ts|tsx)$/.test(file)) {
      // Data (JSON) and anything else imported is kept whole.
      keep(file, path);
      continue;
    }
    const { imports, declares, reexports, stars } = shape(file);
    const here = [...path, id];
    const wanted =
      names === "all" ||
      [...names].some((name) => declares.has(name)) ||
      moduleSideEffects(file) !== false;
    if (wanted && keep(file, path)) {
      for (const each of imports) askFor(file, each.from, each.names, here);
    }
    // Names passed on to the modules they come from.
    if (names === "all") {
      for (const [, each] of reexports) {
        askFor(file, each.from, each.name === "all" ? "all" : new Set([each.name]), here);
      }
      for (const star of stars) askFor(file, star, "all", here);
    } else {
      const rest = new Set<string>();
      for (const name of names) {
        const each = reexports.get(name);
        if (each !== undefined) {
          askFor(file, each.from, each.name === "all" ? "all" : new Set([each.name]), here);
        } else if (!declares.has(name)) {
          rest.add(name);
        }
      }
      if (rest.size > 0) for (const star of stars) askFor(file, star, rest, here);
    }
  }
  return [...kept.values()];
}

/** What the start bundle may not take, and how large it may grow. */
export type StartBundleLimits = {
  /** Modules (repository paths) or npm specifiers, or the start of either, it may never reach. */
  readonly refused: readonly string[];
  /** The largest JSON file it may take, in bytes of source. */
  readonly jsonBytes: number;
  /** The most source, in bytes, all of Webforge's own modules it keeps may come to. */
  readonly totalBytes: number;
};

/** What's wrong with `reached` by `limits`, each saying the path it was reached on. */
export function startBundleFaults(
  reached: readonly Reached[],
  limits: StartBundleLimits,
): string[] {
  const faults: string[] = [];
  const route = (each: Reached) => each.path.join(" → ");
  for (const each of reached) {
    if (limits.refused.some((refused) => each.id.startsWith(refused))) {
      faults.push(`refused: ${route(each)}`);
    }
    if (each.id.endsWith(".json") && each.bytes > limits.jsonBytes) {
      faults.push(`JSON of ${each.bytes} bytes, over ${limits.jsonBytes}: ${route(each)}`);
    }
  }
  const total = reached.reduce((sum, each) => sum + each.bytes, 0);
  if (total > limits.totalBytes) {
    faults.push(`${total} bytes of source in all, over the budget of ${limits.totalBytes}`);
  }
  return faults;
}
