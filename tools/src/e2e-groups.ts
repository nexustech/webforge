// The app's E2E specs in groups of about equal time, one group to each of CI's `app-N` parts
// (#2133). Playwright's `--shard` splits by test count, in order, and the app's specs differ a lot:
// a drag spec runs for minutes, a menu spec for seconds, so the longest shard set how long a ready
// pull request waited.
//
// Each spec's time comes from `e2e/app-durations.json`, each system's own, which
// `pnpm e2e-durations` measures from CI's logs (`tools/src/e2e-durations.ts`). {@link groupsFor}
// gives the longest spec first to the group with the least time so far; a spec the file doesn't
// have yet (a new one) counts as the median, and one it has that's gone is left out. The groups
// depend only on the specs on disk and the file, so every part of one run works out the same ones.
//
// Usage:
//   node tools/src/e2e-groups.ts <system> <group>/<groups> [--one-fit-round]
//     prints that group's spec files on one line, as `pnpm e2e` takes them (`app/add.spec.ts …`);
//     <system> is linux, windows or macos, as `RUNNER_OS` names it, in any case;
//     --one-fit-round leaves out every round of dialog-fit but FIT_ROUND, as Windows' parts of most
//     pull requests do (#3030)
//   node tools/src/e2e-groups.ts <system> --summary [--one-fit-round]
//     prints each group's specs and expected time, for its {@link GROUPS} groups
// It fails, saying why, when the groups wouldn't run every spec exactly once: a spec left out, one
// in two groups, an empty group (which `pnpm e2e` would take as every spec) or a spec's name that
// Playwright would also match to another spec's file.
//
// This file has no relative imports so Node can run it directly with type stripping.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spread } from "@webforge/tools/lib/stats";
import { z } from "zod";

/** The systems CI runs the E2E tests on, as the durations file names them. */
export const SYSTEMS = ["linux", "windows", "macos"] as const;

/** One of {@link SYSTEMS}. */
export type System = (typeof SYSTEMS)[number];

/**
 * How many `app-N` parts each system runs, as ci.yml's `app-groups` says (a test checks they
 * agree): macOS's runners are the slowest (#1808), and some run a whole part up to 1.9 times
 * slower than the rest (#2224). Windows' three parts reached 67% of the limit at the median as the
 * specs grew, so it runs four (#2724). Linux's three, of about 18 minutes, became the longest jobs of
 * a pull request's run once macOS left it, so it runs four of about 14 (#2910).
 */
export const GROUPS: Readonly<Record<System, number>> = { linux: 4, windows: 4, macos: 5 };

/**
 * Playwright's limit on CI for a part's whole run, in minutes, as e2e/playwright.config.ts's
 * `globalTimeout` says (a test checks they agree). macOS's is longer, for its slowest runners
 * (#2224); `pnpm e2e-durations --check` says how close each part comes to it.
 */
export const SUITE_MINUTES: Readonly<Record<System, number>> = {
  linux: 26,
  windows: 26,
  macos: 30,
};

/**
 * dialog-fit's rounds, a spec file each (#2739), and the one Windows runs on a pull request (#3030):
 * the smallest window, where the least fits.
 */
export const isFitRound = (spec: string): boolean => spec.startsWith("app/dialog-fit/");
export const FIT_ROUND = "app/dialog-fit/960-dark.spec.ts";

/** A spec's path, as Playwright and the durations file name it: `app/add.spec.ts`. */
const SPEC = /^app\/[\w./-]+\.spec\.ts$/;

/** `e2e/app-durations.json`: each spec's seconds on each system, and what they were measured from. */
export const durationsSchema = z.object({
  /**
   * What each system's times were measured from: how many runs its medians are taken over, and
   * the first and last of them by when they started. A system can be older than the others, as
   * `pnpm e2e-durations` keeps one that had no fully passed run this time.
   */
  measured: z.record(
    z.enum(SYSTEMS),
    z.object({
      runs: z.number().int().positive(),
      from: z.iso.datetime(),
      to: z.iso.datetime(),
    }),
  ),
  /** Each spec's median seconds, its tests summed, by system. */
  seconds: z.record(z.enum(SYSTEMS), z.record(z.string().regex(SPEC), z.number().nonnegative())),
});

/** What `e2e/app-durations.json` holds. */
export type Durations = z.infer<typeof durationsSchema>;

/** The repository's root. */
const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** Where the durations live, from the repository's root. */
export const DURATIONS_FILE = "e2e/app-durations.json";

/** The specs in `folder` of `e2eDir`, by their path from it (`app/add.spec.ts`), sorted. */
export function specsIn(e2eDir: string, folder: "app" | "export"): string[] {
  return readdirSync(join(e2eDir, folder), { recursive: true, encoding: "utf8" })
    .map((file) => `${folder}/${file.replaceAll("\\", "/")}`)
    .filter((file) => file.endsWith(".spec.ts"))
    .toSorted();
}

/** The app's specs in `e2eDir`, as {@link SPEC} names them, sorted. */
export const appSpecs = (e2eDir: string): string[] => specsIn(e2eDir, "app");

/** `specs` with {@link FIT_ROUND} the only round of dialog-fit. Throws when it isn't there. */
export function oneFitRound(specs: readonly string[]): string[] {
  if (!specs.includes(FIT_ROUND)) throw new Error(`${FIT_ROUND} isn't on disk.`);
  return specs.filter((spec) => spec === FIT_ROUND || !isFitRound(spec));
}

/** A group of specs, and the seconds they're expected to take. */
export interface Group {
  readonly specs: readonly string[];
  readonly seconds: number;
}

/** Plain string order, the same on every system and locale. */
const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * `specs` in `count` groups of about equal time, by `seconds` (see the file's header). Each
 * group's specs are sorted; groups are in the order they were filled.
 */
export function groupsFor(
  specs: readonly string[],
  seconds: Readonly<Record<string, number>>,
  count: number,
): Group[] {
  const known = specs.flatMap((spec) => {
    const time = seconds[spec];
    return time === undefined ? [] : [time];
  });
  const fallback = known.length === 0 ? 1 : spread(known).median;
  const timed = specs
    .map((spec) => ({ spec, time: seconds[spec] ?? fallback }))
    .toSorted((a, b) => b.time - a.time || byName(a.spec, b.spec));
  const groups = Array.from({ length: count }, () => ({ specs: [] as string[], seconds: 0 }));
  for (const { spec, time } of timed) {
    let least = 0;
    for (let at = 1; at < groups.length; at++) {
      if ((groups[at]?.seconds ?? 0) < (groups[least]?.seconds ?? 0)) least = at;
    }
    const group = groups[least];
    if (group === undefined) break;
    group.specs.push(spec);
    group.seconds += time;
  }
  return groups.map((group) => ({ specs: group.specs.toSorted(byName), seconds: group.seconds }));
}

/** Why `groups` wouldn't run each of `specs` exactly once: nothing when they would. */
export function problems(specs: readonly string[], groups: readonly Group[]): string[] {
  const found: string[] = [];
  const seen = new Map<string, number>();
  groups.forEach((group, at) => {
    if (group.specs.length === 0) {
      found.push(`Group ${at + 1} has no specs: pnpm e2e would run every one.`);
    }
    for (const spec of group.specs) seen.set(spec, (seen.get(spec) ?? 0) + 1);
  });
  for (const spec of specs) {
    const times = seen.get(spec) ?? 0;
    if (times !== 1) found.push(`${spec} is in ${times} groups, not one.`);
  }
  for (const spec of seen.keys()) {
    if (!specs.includes(spec)) found.push(`${spec} is in a group but not on disk.`);
  }
  // Playwright takes each file argument as a case-insensitive regex over the file's path.
  for (const spec of specs) {
    const pattern = new RegExp(spec, "i");
    const others = specs.filter((other) => other !== spec && pattern.test(`e2e/${other}`));
    if (others.length > 0) {
      found.push(`${spec}, as Playwright reads it, also matches ${others.join(", ")}.`);
    }
  }
  return found;
}

/** The durations file in `root`. */
export function readDurations(root: string = ROOT): Durations {
  return durationsSchema.parse(JSON.parse(readFileSync(join(root, DURATIONS_FILE), "utf8")));
}

/** `RUNNER_OS`'s name, or the durations file's, as a {@link System}. */
export function systemOf(name: string): System | undefined {
  const lower = name.toLowerCase();
  return SYSTEMS.find((system) => system === lower);
}

/** "12 min 30 s". */
function minutes(seconds: number): string {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)} min ${whole % 60} s`;
}

/** What the command line prints, or why it fails. */
export function run(
  args: readonly string[],
  root: string = ROOT,
): { readonly out: string } | { readonly error: string } {
  const [name = "", which = "", option] = args;
  const system = systemOf(name);
  const part = /^(\d+)\/(\d+)$/.exec(which);
  const known = option === undefined || option === "--one-fit-round";
  if (system === undefined || !known || (which !== "--summary" && part === null)) {
    return {
      error:
        "Usage: node tools/src/e2e-groups.ts <linux|windows|macos> <group>/<groups> | --summary, and --one-fit-round",
    };
  }
  const count = part === null ? GROUPS[system] : Number(part[2]);
  const index = part === null ? 0 : Number(part[1]);
  if (count < 1 || (part !== null && (index < 1 || index > count))) {
    return { error: `There's no group ${which}.` };
  }
  const onDisk = appSpecs(join(root, "e2e"));
  const specs = option === undefined ? onDisk : oneFitRound(onDisk);
  const groups = groupsFor(specs, readDurations(root).seconds[system], count);
  const wrong = problems(specs, groups);
  if (wrong.length > 0) return { error: wrong.join("\n") };
  if (part !== null) return { out: groups[index - 1]?.specs.join(" ") ?? "" };
  return {
    out: groups
      .map(
        (group, at) =>
          `app-${at + 1}: ${group.specs.length} specs, ${minutes(group.seconds)}\n  ${group.specs.join("\n  ")}`,
      )
      .join("\n"),
  };
}

if (import.meta.main) {
  try {
    const result = run(process.argv.slice(2));
    if ("error" in result) {
      for (const line of result.error.split("\n")) console.error(`::error::${line}`);
      process.exitCode = 1;
    } else {
      console.log(result.out);
    }
  } catch (error) {
    console.error(`::error::${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
