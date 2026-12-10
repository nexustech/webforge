import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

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
const reportSchema = z.object({
  summary: z.object({ changed: z.number(), unchanged: z.number() }),
  diagnostics: z.array(
    z.object({
      category: z.string().optional(),
      message: z.string().optional(),
      location: z
        .object({ path: z.string().optional(), start: z.object({ line: z.number() }).optional() })
        .optional(),
    }),
  ),
});

/**
 * The plugins' diagnostics from Biome linting `targets` in `cwd` with the config in `configFolder`,
 * in the order Biome reports them. It throws rather than read a run that went wrong as nothing
 * reported: no report (a plugin Biome can't read gives only its error), an internal error (a
 * target that isn't there), a run that read no file, or a plugin's own runtime error.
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
  let parsed: unknown;
  try {
    parsed = JSON.parse(run.stdout);
  } catch {
    throw new Error(`Biome gave no report (exit ${run.status}): ${run.stderr}`);
  }
  const report = reportSchema.parse(parsed);
  const internal = report.diagnostics.find(({ category }) => category?.startsWith("internalError"));
  if (internal !== undefined) {
    throw new Error(`Biome failed (${internal.category}): ${internal.message ?? ""}`);
  }
  if (report.summary.changed + report.summary.unchanged === 0) {
    throw new Error(`Biome read no file in ${cwd} (${targets.join(" ")})`);
  }
  return report.diagnostics
    .filter(({ category }) => category === "plugin")
    .map(({ location, message = "" }) => {
      const line = location?.start?.line ?? 0;
      // A grit pattern that fails as it runs reports at line 0, or as "errored:".
      if (line === 0 || message.includes("errored:")) {
        throw new Error(`A plugin failed as it ran: ${message}`);
      }
      return { path: (location?.path ?? "").replaceAll("\\", "/"), line };
    });
}

/** `path` with forward slashes, as Biome's config reads paths on every system. */
const slashed = (path: string) => path.replaceAll("\\", "/");

/** `biome.json`, as far as the guards are read from it. */
const biomeConfigSchema = z.object({
  files: z.object({ includes: z.array(z.string()).optional() }).optional(),
  overrides: z
    .array(
      z.object({
        includes: z.array(z.string()).optional(),
        plugins: z.array(z.string()).optional(),
      }),
    )
    .optional(),
});

const biomeConfigIn = (root: string) =>
  biomeConfigSchema.parse(JSON.parse(readFileSync(join(root, "biome.json"), "utf8")));

/** A guard: a grit plugin and the paths `biome.json` runs it on (its override's `includes`). */
export interface Guard {
  /** The plugin, from the repository's root, e.g. `tools/biome/no-hand-built-ipc.grit`. */
  readonly plugin: string;
  /** Its override's globs, in order; one starting `!` leaves those paths out. */
  readonly includes: readonly string[];
}

/** The guards `biome.json` at `root` runs: each override's plugins, with its paths. */
export function guardsIn(root: string): Guard[] {
  return (biomeConfigIn(root).overrides ?? []).flatMap(({ includes = [], plugins = [] }) =>
    plugins.map((plugin) => ({ plugin: plugin.replace(/^\.\//, ""), includes })),
  );
}

/**
 * What `guard` reports in the checkout at `root`, as `biome ci` would fail on it. Biome lints the
 * repository with a config of its own in `scratch` (a folder inside the repository: Biome's
 * ignore-file reader fails on a config outside the root it's given) that runs only that plugin,
 * as an override on the guard's own paths. So Biome, not this code, decides which files a guard
 * covers, dot-folders and its globs' order included. `biome.json`'s own file exclusions and
 * `.gitignore` apply, and so does a `biome-ignore`.
 */
export function guardReports(root: string, guard: Guard, scratch: string): PluginDiagnostic[] {
  const files = biomeConfigIn(root).files?.includes;
  writeFileSync(
    join(scratch, "biome.json"),
    JSON.stringify({
      root: true,
      // Forward slashes: Biome's ignore-file reader fails on a Windows root written with `\`.
      vcs: { enabled: true, clientKind: "git", useIgnoreFile: true, root: slashed(resolve(root)) },
      ...(files === undefined ? {} : { files: { includes: files } }),
      overrides: [{ includes: guard.includes, plugins: [slashed(resolve(root, guard.plugin))] }],
    }),
  );
  return pluginDiagnostics(["."], root, scratch);
}
