// What a built script is made of (#892, #3004), read from the path comment the bundler writes
// before each module. A module it writes none for counts with the one before it, so the sizes are
// approximate; together they are all the script weighs.

/** A module of the bundle, by the path the bundler's own comment gives it. */
const MODULE_PATH = /^\/\/ (\S+\/\S+)$/gm;

/** Stands for the path of what comes before a script's first path comment. */
export const UNNAMED = "(no path)";

/** A static import's target, relative (a chunk) or bare (a package), at the start of a line. */
export const STATIC_IMPORT = /^import\s(?:[^;]*?\sfrom\s*)?"([^"]+)"/gm;

/** The bundler's own helpers, the one path that is no file's. */
const RUNTIME = "\\0rolldown/runtime.js";

/** Each module of `code` in order, its path ({@link UNNAMED} for what has none) and its bytes. */
export function modulesOf(code: string): { readonly path: string; readonly bytes: number }[] {
  const starts = [...code.matchAll(MODULE_PATH)].map(({ 1: path = "", index }) => ({
    path,
    index,
  }));
  return [{ path: UNNAMED, index: 0 }, ...starts].map(({ path, index }, at, all) => ({
    path: path === RUNTIME ? UNNAMED : path,
    bytes: Buffer.byteLength(code.slice(index, all[at + 1]?.index)),
  }));
}

/** The npm package the module at `path` is in, if it's in one. */
const npmPackageAt = (path: string): string | undefined =>
  /.*\bnode_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(path)?.[1];

/**
 * The package the module at `path` is in: an npm one, Webforge's own, or the app itself. Any other
 * path is its own name.
 */
export function packageAt(path: string): string {
  const npm = npmPackageAt(path);
  if (npm !== undefined) return npm;
  const [, own] = /^(?:\.\.\/)+packages\/([^/]+)\//.exec(path) ?? [];
  if (own !== undefined) return `@webforge/${own}`;
  return path.startsWith("src/") ? "apps/desktop" : path;
}

/** The dependencies large enough to have a line of their own in {@link kindAt}. */
const LARGE_DEPENDENCIES = ["react-dom", "zod"];

/**
 * The kind of code the module at `path` is, for saying which grew (#3004): few, as sizes written
 * down for more would be out of date by the next merge.
 */
export function kindAt(path: string): string {
  const npm = npmPackageAt(path);
  if (npm !== undefined) return LARGE_DEPENDENCIES.includes(npm) ? npm : "other dependencies";
  return /(?:^|\/)packages\/i18n\/src\/en\//.test(path) ? "English strings" : "our own code";
}

/** The bytes of `modules` by the group `groupOf` puts each path in. */
export function weighBy(
  modules: readonly { readonly path: string; readonly bytes: number }[],
  groupOf: (path: string) => string,
): Map<string, number> {
  const weights = new Map<string, number>();
  for (const { path, bytes } of modules) {
    const group = groupOf(path);
    weights.set(group, (weights.get(group) ?? 0) + bytes);
  }
  return weights;
}

/** `weights` as lines, the largest first. */
export const weightLines = (weights: ReadonlyMap<string, number>): string =>
  [...weights]
    .sort(([, a], [, b]) => b - a)
    .map(([name, weight]) => `${String(weight).padStart(9)} ${name}`)
    .join("\n");

/** How each group of `now` compares with what it `was`, as lines, what grew most first. */
export function growthLines(
  now: ReadonlyMap<string, number>,
  was: Readonly<Record<string, number>>,
): string {
  return [...new Set([...now.keys(), ...Object.keys(was)])]
    .map((name) => ({ name, bytes: now.get(name) ?? 0, before: was[name] ?? 0 }))
    .sort((a, b) => b.bytes - b.before - (a.bytes - a.before))
    .map(({ name, bytes, before }) => {
      const change = bytes - before;
      return `${`${change < 0 ? "" : "+"}${change}`.padStart(9)} ${name}: ${bytes}, from ${before}`;
    })
    .join("\n");
}
