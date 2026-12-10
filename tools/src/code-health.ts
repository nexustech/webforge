import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { optionIn } from "@webforge/tools/lib/args";
import {
  guardCoversAFile,
  guardReports,
  guardsIn,
  onlyRootBiomeConfig,
  trackedFiles,
} from "@webforge/tools/lib/biome-plugin";
import { type DuplicateBlock, duplicatesIn } from "@webforge/tools/lib/duplicates";
import { listProductFiles, PRODUCT_RULE_VERSION } from "@webforge/tools/lib/product-files";

// `pnpm code-health` (#2276): the code's health for the Monday look back (product owner, 10 Dec
// 2026), to show whether the refactoring does what the code structure review meant it to: duplicate
// blocks, large files, product lines per package, and what each refactoring guard still reports.
// A light run, not a heavy one. `--json <file>` writes the snapshot; `--compare <file>` prints the
// change against an earlier one.

/** The snapshot's format; raise it when its fields change. */
export const SNAPSHOT_VERSION = 1;

/** What the snapshot is measured by: two snapshots compare only when these are the same. */
export const SETTINGS = {
  productRule: PRODUCT_RULE_VERSION,
  largeLines: 400,
  veryLargeLines: 1000,
  duplicateMinLines: 10,
} as const;

/** The code's health at one commit. */
export interface Snapshot {
  readonly version: number;
  readonly settings: typeof SETTINGS;
  readonly commit?: string;
  readonly productLines: number;
  readonly productFiles: number;
  readonly linesByPackage: Readonly<Record<string, number>>;
  readonly largeFiles: readonly { readonly path: string; readonly lines: number }[];
  readonly duplicates: {
    readonly blocks: number;
    readonly lines: number;
    readonly largest: readonly DuplicateBlock[];
  };
  readonly guards: Readonly<Record<string, number>>;
  /** Guards whose paths take no tracked file: their 0 would mean nothing, so they're named. */
  readonly guardsCoveringNothing: readonly string[];
}

/** The lines of `text`, as an editor counts them: a last line without a newline counts. */
export function lineCount(text: string): number {
  if (text === "") return 0;
  return text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
}

/** The workspace a product file is in: `packages/<name>`, `apps/<name>` or `tools`. */
export function packageOf(path: string): string {
  const [root = "", name = ""] = path.split("/");
  return root === "tools" ? "tools" : `${root}/${name}`;
}

/** The snapshot of the checkout at `root`. */
export async function measure(root: string, commit?: string): Promise<Snapshot> {
  const files = listProductFiles(root).map((path) => ({
    path,
    lines: lineCount(readFileSync(join(root, path), "utf8")),
  }));
  const linesByPackage: Record<string, number> = {};
  for (const { path, lines } of files) {
    const name = packageOf(path);
    linesByPackage[name] = (linesByPackage[name] ?? 0) + lines;
  }
  const duplicates = await duplicatesIn(
    root,
    files.map(({ path }) => path),
    SETTINGS.duplicateMinLines,
  );
  // Inside the repository, where git ignores it: Biome's ignore-file reader fails on a config
  // outside the root it's given.
  const cache = join(root, "node_modules", ".cache", "code-health");
  mkdirSync(cache, { recursive: true });
  // A folder of this run's own, so two runs at once can't write over each other's config.
  const scratch = mkdtempSync(join(cache, "run-"));
  try {
    const tracked = trackedFiles(root);
    onlyRootBiomeConfig(tracked);
    const all = guardsIn(root);
    const guardsCoveringNothing = all
      .filter((guard) => !guardCoversAFile(guard, tracked))
      .map(({ plugin }) => plugin);
    const guards = Object.fromEntries(
      all
        .filter(({ plugin }) => !guardsCoveringNothing.includes(plugin))
        .map((guard) => [guard.plugin, guardReports(root, guard, scratch).length]),
    );
    return {
      version: SNAPSHOT_VERSION,
      settings: SETTINGS,
      ...(commit === undefined ? {} : { commit }),
      productLines: files.reduce((sum, { lines }) => sum + lines, 0),
      productFiles: files.length,
      linesByPackage: Object.fromEntries(Object.entries(linesByPackage).toSorted()),
      largeFiles: files
        .filter(({ lines }) => lines > SETTINGS.largeLines)
        .toSorted((a, b) => b.lines - a.lines || a.path.localeCompare(b.path)),
      duplicates: {
        blocks: duplicates.length,
        lines: duplicates.reduce((sum, { lines }) => sum + lines, 0),
        largest: duplicates.slice(0, 10),
      },
      guards,
      guardsCoveringNothing,
    };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

const count = (n: number) => n.toLocaleString("en-GB");

/** The snapshot as `pnpm code-health` prints it. */
export function report(snapshot: Snapshot): string {
  const over = (limit: number) => snapshot.largeFiles.filter(({ lines }) => lines > limit);
  const share =
    snapshot.productLines === 0 ? 0 : (100 * snapshot.duplicates.lines) / snapshot.productLines;
  return [
    `Product code: ${count(snapshot.productLines)} lines in ${count(snapshot.productFiles)} files.`,
    "",
    `Duplicated blocks of ${SETTINGS.duplicateMinLines} lines or more: ${count(snapshot.duplicates.blocks)}, ${count(snapshot.duplicates.lines)} lines (${share.toFixed(1)}% of product lines). The largest:`,
    ...snapshot.duplicates.largest.map(
      ({ lines, first, second }) => `  ${count(lines)} lines: ${first} and ${second}`,
    ),
    "",
    `Files over ${count(SETTINGS.largeLines)} lines: ${over(SETTINGS.largeLines).length}; over ${count(SETTINGS.veryLargeLines)}: ${over(SETTINGS.veryLargeLines).length}.`,
    ...over(SETTINGS.largeLines).map(({ path, lines }) => `  ${count(lines)}  ${path}`),
    "",
    "Product lines by package:",
    ...Object.entries(snapshot.linesByPackage).map(([name, lines]) => `  ${count(lines)}  ${name}`),
    "",
    "What each refactoring guard still reports:",
    ...Object.entries(snapshot.guards).map(([plugin, reports]) => `  ${count(reports)}  ${plugin}`),
    ...snapshot.guardsCoveringNothing.map(
      (plugin) => `  covers no file: ${plugin} (its paths in biome.json take no tracked file)`,
    ),
  ].join("\n");
}

/**
 * Why `earlier` and `now` can't be compared, or `undefined` when they can: a snapshot of another
 * format, or measured by another product rule or other thresholds, would show a change in counting
 * as a change in the code.
 */
export function incomparable(earlier: Snapshot, now: Snapshot): string | undefined {
  if (earlier.version !== now.version) {
    return `The earlier snapshot is of format ${earlier.version}, this one ${now.version}: take both with the same pnpm code-health.`;
  }
  const changed = Object.keys(SETTINGS).filter(
    (key) =>
      earlier.settings[key as keyof typeof SETTINGS] !== now.settings[key as keyof typeof SETTINGS],
  );
  return changed.length === 0
    ? undefined
    : `The snapshots were measured differently (${changed.join(", ")}), so a difference would be the counting's, not the code's. Measure the earlier commit again with this pnpm code-health.`;
}

/** How a number moved: `1,200 (+40)`, `1,200 (no change)`. */
const moved = (now: number, earlier: number | undefined) => {
  if (earlier === undefined) return `${count(now)} (new)`;
  const change = now - earlier;
  return `${count(now)} (${change === 0 ? "no change" : `${change > 0 ? "+" : ""}${count(change)}`})`;
};

/** The change from `earlier` to `now`, as `--compare` prints it. */
export function comparison(earlier: Snapshot, now: Snapshot): string {
  const over = (snapshot: Snapshot, limit: number) =>
    snapshot.largeFiles.filter(({ lines }) => lines > limit).length;
  const names = [
    ...new Set([...Object.keys(earlier.linesByPackage), ...Object.keys(now.linesByPackage)]),
  ].toSorted();
  const guards = [
    ...new Set([...Object.keys(earlier.guards), ...Object.keys(now.guards)]),
  ].toSorted();
  const nowLarge = new Set(now.largeFiles.map(({ path }) => path));
  const earlierLarge = new Set(earlier.largeFiles.map(({ path }) => path));
  return [
    `Against ${earlier.commit ?? "the earlier snapshot"}:`,
    `  Product lines: ${moved(now.productLines, earlier.productLines)}`,
    `  Duplicated blocks: ${moved(now.duplicates.blocks, earlier.duplicates.blocks)}, lines ${moved(now.duplicates.lines, earlier.duplicates.lines)}`,
    `  Files over ${count(SETTINGS.largeLines)} lines: ${moved(over(now, SETTINGS.largeLines), over(earlier, SETTINGS.largeLines))}; over ${count(SETTINGS.veryLargeLines)}: ${moved(over(now, SETTINGS.veryLargeLines), over(earlier, SETTINGS.veryLargeLines))}`,
    ...[...nowLarge]
      .filter((path) => !earlierLarge.has(path))
      .map((path) => `    now over: ${path}`),
    ...[...earlierLarge]
      .filter((path) => !nowLarge.has(path))
      .map((path) => `    no longer over: ${path}`),
    "  Product lines by package:",
    ...names.map(
      (name) =>
        `    ${name}: ${name in now.linesByPackage ? moved(now.linesByPackage[name] ?? 0, earlier.linesByPackage[name]) : "gone"}`,
    ),
    "  Guards:",
    ...guards.map(
      (plugin) =>
        `    ${plugin}: ${plugin in now.guards ? moved(now.guards[plugin] ?? 0, earlier.guards[plugin]) : "gone"}`,
    ),
  ].join("\n");
}

/** `pnpm code-health [--json <file>] [--compare <file>]`, on the checkout at `root`. */
export async function main(
  args: readonly string[],
  root: string,
  commit?: string,
): Promise<string> {
  const now = await measure(root, commit);
  const json = optionIn(args, "--json");
  if (json !== undefined) writeFileSync(json, `${JSON.stringify(now, null, 2)}\n`);
  const against = optionIn(args, "--compare");
  if (against === undefined) return report(now);
  const earlier = JSON.parse(readFileSync(against, "utf8")) as Snapshot;
  const why = incomparable(earlier, now);
  if (why !== undefined) throw new Error(why);
  return `${report(now)}\n\n${comparison(earlier, now)}`;
}

if (import.meta.main) {
  const root = join(fileURLToPath(new URL(".", import.meta.url)), "../..");
  const head = spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" });
  const commit = head.status === 0 ? head.stdout.trim() : undefined;
  try {
    console.log(await main(process.argv.slice(2), relative(process.cwd(), root) || ".", commit));
  } catch (error: unknown) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
