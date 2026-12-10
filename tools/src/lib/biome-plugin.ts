import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, matchesGlob, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Running Biome with one grit plugin and reading what it reports (#2276): the plugins' own tests
// (`grit-probes.test-helper.ts`) and `pnpm code-health`'s guard counts both lint this way, so a
// count and a test see the same diagnostics. Imported as `@webforge/tools/lib/biome-plugin`.

/** Biome's command, as the repository has it. */
const BIOME = fileURLToPath(
  new URL("../../../node_modules/@biomejs/biome/bin/biome", import.meta.url),
);

/** A plugin's diagnostic: the file, by Biome's path for it, and the line it starts on (from 1). */
export interface PluginDiagnostic {
  readonly path: string;
  readonly line: number;
}

/** Biome's `--reporter=json` report, as far as it's read here. */
interface BiomeReport {
  readonly diagnostics: readonly {
    readonly category: string;
    readonly location: { readonly path: string; readonly start: { readonly line: number } };
  }[];
}

/**
 * The plugins' diagnostics from Biome linting `targets` in `cwd` with the config in `configFolder`,
 * in the order Biome reports them. A plugin Biome can't read gives no report, only its error, so
 * that's thrown, not JSON's "Unexpected end of JSON input".
 */
export function pluginDiagnostics(
  targets: readonly string[],
  cwd: string,
  configFolder?: string,
): PluginDiagnostic[] {
  const config = configFolder === undefined ? [] : [`--config-path=${configFolder}`];
  const run = spawnSync(
    process.execPath,
    [BIOME, "lint", ...config, "--reporter=json", "--max-diagnostics=none", ...targets],
    { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
  );
  if (run.error) throw run.error;
  let report: BiomeReport;
  try {
    report = JSON.parse(run.stdout) as BiomeReport;
  } catch {
    throw new Error(`Biome gave no report (exit ${run.status}): ${run.stderr}`);
  }
  return report.diagnostics
    .filter((diagnostic) => diagnostic.category === "plugin")
    .map(({ location }) => ({
      path: location.path.replaceAll("\\", "/"),
      line: location.start.line,
    }));
}

/** `path` with forward slashes, as Biome's config reads paths on every system. */
const slashed = (path: string) => path.replaceAll("\\", "/");

/** A guard: a grit plugin and the paths `biome.json` runs it on (its override's `includes`). */
export interface Guard {
  /** The plugin, from the repository's root, e.g. `tools/biome/no-hand-built-ipc.grit`. */
  readonly plugin: string;
  /** Its paths' globs; one starting `!` leaves those paths out. */
  readonly includes: readonly string[];
}

/** The guards `biome.json` at `root` runs: each override's plugins, with its paths. */
export function guardsIn(root: string): Guard[] {
  const config = JSON.parse(readFileSync(join(root, "biome.json"), "utf8")) as {
    overrides?: { includes?: string[]; plugins?: string[] }[];
  };
  return (config.overrides ?? []).flatMap(({ includes = [], plugins = [] }) =>
    plugins.map((plugin) => ({ plugin: plugin.replace(/^\.\//, ""), includes })),
  );
}

/** Whether `guard` runs on `path` (from the root, with `/`): a glob takes it and none leaves it. */
export function guardCovers(guard: Guard, path: string): boolean {
  const taken = guard.includes.filter((glob) => !glob.startsWith("!"));
  const left = guard.includes.filter((glob) => glob.startsWith("!")).map((glob) => glob.slice(1));
  return (
    taken.some((glob) => matchesGlob(path, glob)) && !left.some((glob) => matchesGlob(path, glob))
  );
}

/**
 * What `guard` reports in the checkout at `root`, as `biome.json` would fail on it: Biome lints
 * the repository with only that plugin (a config of its own in `scratch`, a folder inside the
 * repository, honouring `.gitignore`),
 * and the diagnostics outside the guard's paths are dropped. A `biome-ignore` still applies.
 */
export function guardReports(root: string, guard: Guard, scratch: string): PluginDiagnostic[] {
  writeFileSync(
    join(scratch, "biome.json"),
    JSON.stringify({
      root: true,
      // Forward slashes: Biome's ignore-file reader fails on a Windows root written with `\`.
      vcs: { enabled: true, clientKind: "git", useIgnoreFile: true, root: slashed(resolve(root)) },
      plugins: [slashed(resolve(root, guard.plugin))],
    }),
  );
  return pluginDiagnostics(["."], root, scratch).filter((diagnostic) =>
    guardCovers(guard, diagnostic.path),
  );
}
