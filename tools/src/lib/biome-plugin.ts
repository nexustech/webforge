import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { isAbsolute, join, matchesGlob, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

// Running Biome with one grit plugin and reading what it reports (#2276): the plugins' own tests
// (`grit-probes.test-helper.ts`) and `pnpm code-health`'s guard counts both lint this way, so a
// count and a test see the same diagnostics. Imported as `@webforge/tools/lib/biome-plugin`. The
// React rules' test (`react-lint.test.ts`, #2649) reads every rule's diagnostics the same way.

/** Biome's command, as the repository has it. */
const BIOME = fileURLToPath(
  new URL("../../../node_modules/@biomejs/biome/bin/biome", import.meta.url),
);

/** A plugin's diagnostic: the file, by Biome's path for it, and the line it starts on (from 1). */
export interface PluginDiagnostic {
  readonly path: string;
  readonly line: number;
}

/**
 * Any of Biome's lint diagnostics: its category (`lint/security/…`, `plugin`), its severity (`error`
 * fails `biome ci`, `warning` and `information` don't) and its file.
 */
export interface LintDiagnostic {
  readonly category: string;
  readonly severity: string;
  readonly path: string;
}

/** Biome's `--reporter=json` report, as far as it's read here. */
const reportSchema = z.object({
  summary: z.object({ changed: z.number(), unchanged: z.number() }),
  diagnostics: z.array(
    z.object({
      category: z.string().optional(),
      severity: z.string().optional(),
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
  const { parsed, what } = biomeLintReport(targets, cwd, configFolder);
  return diagnosticsIn(parsed, what);
}

/**
 * Every diagnostic from Biome linting `targets` in `cwd` with the config in `configFolder`, rules'
 * and plugins' alike, with the same checks as {@link pluginDiagnostics} that the run went right.
 */
export function lintDiagnostics(
  targets: readonly string[],
  cwd: string,
  configFolder?: string,
): LintDiagnostic[] {
  const { parsed, what } = biomeLintReport(targets, cwd, configFolder);
  return checkedReport(parsed, what).diagnostics.map(
    ({ category = "", severity = "", location }) => ({
      category,
      severity,
      path: slashed(location?.path ?? ""),
    }),
  );
}

/**
 * Biome's JSON report of linting `targets` in `cwd`, unread, and `what`, the run's name for an
 * error; or an error when Biome gave no report.
 */
function biomeLintReport(
  targets: readonly string[],
  cwd: string,
  configFolder?: string,
): { readonly parsed: unknown; readonly what: string } {
  const config = configFolder === undefined ? [] : [`--config-path=${configFolder}`];
  const run = spawnSync(
    process.execPath,
    [BIOME, "lint", ...config, "--reporter=json", "--max-diagnostics=none", ...targets],
    { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
  );
  if (run.error) throw run.error;
  try {
    return { parsed: JSON.parse(run.stdout), what: `${cwd} (${targets.join(" ")})` };
  } catch {
    throw new Error(`Biome gave no report (exit ${run.status}): ${run.stderr}`);
  }
}

/** Biome's report, or an error when the run went wrong: an internal error, or no file read. */
function checkedReport(parsed: unknown, what: string): z.infer<typeof reportSchema> {
  const report = reportSchema.parse(parsed);
  const internal = report.diagnostics.find(({ category }) => category?.startsWith("internalError"));
  if (internal !== undefined) {
    throw new Error(`Biome failed (${internal.category}): ${internal.message ?? ""}`);
  }
  if (report.summary.changed + report.summary.unchanged === 0) {
    throw new Error(`Biome read no file in ${what}`);
  }
  return report;
}

/**
 * The plugins' diagnostics in Biome's JSON report of a run over `what`, or an error when the run
 * went wrong: an internal error, no file read, or a plugin diagnostic with no file or line, or one
 * a plugin's own runtime error gave (at line 0, or as "errored:").
 */
export function diagnosticsIn(parsed: unknown, what: string): PluginDiagnostic[] {
  return checkedReport(parsed, what)
    .diagnostics.filter(({ category }) => category === "plugin")
    .map(({ location, message = "" }) => {
      const line = location?.start?.line ?? 0;
      const path = location?.path;
      if (line === 0 || message.includes("errored:")) {
        throw new Error(`A plugin failed as it ran: ${message}`);
      }
      if (path === undefined || path === "") {
        throw new Error(`A plugin reported with no file: ${message}`);
      }
      return { path: slashed(path), line };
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

/** The files git tracks in the checkout at `root`, by their paths from it (with `/`). */
export function trackedFiles(root: string): string[] {
  const run = spawnSync("git", ["ls-files", "-z"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (run.error) throw run.error;
  if (run.status !== 0) throw new Error(`git ls-files failed in ${root}: ${run.stderr}`);
  return run.stdout.split("\0").filter((path) => path !== "");
}

/**
 * Refuses a checkout whose tracked files hold a `biome.json` besides the root's: Biome would apply
 * a nested one's plugins in every guard's run, and its report doesn't name the plugin, so their
 * reports would be added to every guard's count.
 */
export function onlyRootBiomeConfig(tracked: readonly string[]): void {
  const nested = tracked.filter(
    (path) => path.endsWith("/biome.json") || path.endsWith("/biome.jsonc"),
  );
  if (nested.length > 0) {
    throw new Error(
      `Guard counts read only the root biome.json, but these are tracked too: ${nested.join(", ")}`,
    );
  }
}

/**
 * Whether any of the `tracked` files is on `guard`'s paths: a guard that covers no file reports
 * nothing, which would read as a clean 0. It's a check for paths that match nothing, not the count,
 * and it's approximate both ways. It reads the override's `includes` only, not `biome.json`'s
 * `files.includes` or what `.gitignore` leaves out of a tracked file, so it can find a file Biome
 * never runs the guard on. And Node's `matchesGlob` doesn't match into dot-folders, so it can miss
 * one Biome does.
 */
export function guardCoversAFile(guard: Guard, tracked: readonly string[]): boolean {
  const taken = guard.includes.filter((glob) => !glob.startsWith("!"));
  const left = guard.includes.filter((glob) => glob.startsWith("!")).map((glob) => glob.slice(1));
  return tracked.some(
    (path) =>
      taken.some((glob) => matchesGlob(path, glob)) &&
      !left.some((glob) => matchesGlob(path, glob)),
  );
}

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
 * repository with a config of its own in `scratch` (a folder inside the root once links are
 * resolved: Biome's ignore-file reader fails on a config outside the root) that runs only that plugin,
 * as an override on the guard's own paths. So Biome, not this code, decides which files a guard
 * covers, dot-folders and its globs' order included. `biome.json`'s own file exclusions and
 * `.gitignore` apply, and so does a `biome-ignore`.
 *
 * Biome is given the checkout's real path (#2308). A process sees its folder by its real path, so
 * through a symlink (macOS's temp folder, `/var` to `/private/var`) the files it walks weren't
 * under the VCS root it was given, and its ignore-file reader panicked.
 */
export function guardReports(root: string, guard: Guard, scratch: string): PluginDiagnostic[] {
  const real = realpathSync(root);
  const config = realpathSync(scratch);
  const inside = relative(real, config);
  if (inside === "" || inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
    throw new Error(
      `The guard count's scratch folder must be inside the checkout once links are resolved, but ${config} isn't inside ${real}.`,
    );
  }
  const files = biomeConfigIn(real).files?.includes;
  writeFileSync(
    join(config, "biome.json"),
    JSON.stringify({
      root: true,
      // Forward slashes: Biome's ignore-file reader fails on a Windows root written with `\`.
      vcs: { enabled: true, clientKind: "git", useIgnoreFile: true, root: slashed(real) },
      ...(files === undefined ? {} : { files: { includes: files } }),
      overrides: [{ includes: guard.includes, plugins: [slashed(resolve(real, guard.plugin))] }],
    }),
  );
  return pluginDiagnostics(["."], real, config);
}
