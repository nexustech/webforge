// The audit's ignored advisories stay with the build tools (#1861). `auditConfig.ignoreGhsas` in
// pnpm-workspace.yaml silences an advisory on every path, the production audit's included: tar's
// are ignored because only electron-builder and node-gyp reach tar, picomatch's because only the
// test tools do. This fails if a copy of an ignored advisory's package that falls in its vulnerable
// range is shipped after all, in either of:
// - the desktop app's production dependencies, which electron-builder copies into the app with all
//   of theirs (`pnpm --filter @webforge/desktop list --prod`), named with the path that brings it;
// - the packages the build says the app ships (`--notices <dir>`, the build's `out/notices`, read
//   by `third-party-notices.ts`, which writes it): what its bundles hold, from devDependencies too.
// When no installed copy anywhere is vulnerable any more, it warns that the entry can come out.
//
// Usage: node tools/src/audit-ignores.ts [--notices apps/desktop/out/notices]
// It runs GitHub's CLI (`gh api advisories/<id>`, one call an advisory) for each advisory's
// packages and ranges, as the audit's own report leaves ignored advisories out, and fails, naming
// the advisory, when one can't be read. It runs `pnpm list`, so the dependencies must be installed.
//
// This file has no relative imports so Node can run it directly with type stripping.

import { execFileSync, execSync, type StdioOptions } from "node:child_process";
import { readFileSync } from "node:fs";
import { readNotices } from "@webforge/tools/third-party-notices";
import { z } from "zod";

/** Runs a command with `args` and gives what it printed; injected in tests. */
export type Run = (command: string, args: readonly string[]) => string;

/** An installed copy of a package, and the dependencies that bring it in. */
export type Copy = { readonly name: string; readonly version: string; readonly path: string };

/** An advisory's vulnerable range for one npm package. */
export type Affected = { readonly name: string; readonly range: string };

/** An ignored advisory, and the npm packages it is about. */
export type Advisory = { readonly id: string; readonly affected: readonly Affected[] };

/** The IDs `auditConfig.ignoreGhsas` lists in pnpm-workspace.yaml, comments left out. */
export function parseIgnoredGhsas(workspaceYaml: string): string[] {
  const ids: string[] = [];
  let section: "none" | "audit" | "list" = "none";
  for (const line of workspaceYaml.split(/\r?\n/)) {
    if (/^\S/.test(line) && !line.startsWith("#")) {
      section = line.startsWith("auditConfig:") ? "audit" : "none";
    } else if (section !== "none" && /^ {2}\S/.test(line) && !line.trim().startsWith("#")) {
      section = line.trim() === "ignoreGhsas:" ? "list" : "audit";
    } else if (section === "list") {
      const id = /^\s*-\s*(GHSA-[\w-]+)/.exec(line)?.[1];
      if (id !== undefined) ids.push(id);
    }
  }
  return ids;
}

const advisorySchema = z.object({
  ghsa_id: z.string(),
  vulnerabilities: z.array(
    z.object({
      package: z.object({ ecosystem: z.string(), name: z.string() }),
      vulnerable_version_range: z.string().nullable(),
    }),
  ),
});

/** `id`'s npm packages and ranges, from GitHub's advisory API; throws, naming it, if it can't. */
export function readAdvisory(id: string, run: Run): Advisory {
  let parsed: z.infer<typeof advisorySchema>;
  try {
    parsed = advisorySchema.parse(JSON.parse(run("gh", ["api", `advisories/${id}`])));
  } catch (error) {
    const why = error instanceof Error ? error.message.split("\n")[0] : String(error);
    throw new Error(`${id}: GitHub's advisory API can't be read (${why}), so it isn't checked`);
  }
  const affected = parsed.vulnerabilities
    .filter((each) => each.package.ecosystem === "npm")
    .map((each) => ({ name: each.package.name, range: each.vulnerable_version_range ?? "" }));
  if (affected.length === 0) throw new Error(`${id}: GitHub lists no npm package for it`);
  return { id, affected };
}

/** `a` against `b`, as versions: negative, zero or positive. A pre-release comes before its release. */
export function compareVersions(a: string, b: string): number {
  const [mainA = "", preA] = a.trim().split("-", 2);
  const [mainB = "", preB] = b.trim().split("-", 2);
  const left = mainA.split(".").map(Number);
  const right = mainB.split(".").map(Number);
  for (let at = 0; at < Math.max(left.length, right.length); at++) {
    const difference = (left[at] ?? 0) - (right[at] ?? 0);
    if (difference !== 0) return difference;
  }
  if (preA === preB) return 0;
  if (preA === undefined) return 1;
  if (preB === undefined) return -1;
  return preA.localeCompare(preB, undefined, { numeric: true });
}

/**
 * Whether `version` is in `range`, as GitHub writes them: comparators joined by commas
 * (`>= 7.0.0, < 7.5.21`, `< 8.0.0`, `= 1.2.3`). An empty range is every version.
 */
export function inRange(version: string, range: string): boolean {
  return range
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .every((part) => {
      const match = /^(<=|>=|<|>|=)?\s*(\d+(?:\.\d+)*(?:-[\w.]+)?)$/.exec(part);
      if (match === null) throw new Error(`A range GitHub wrote that isn't understood: "${range}"`);
      const order = compareVersions(version, match[2] ?? "");
      switch (match[1]) {
        case "<":
          return order < 0;
        case "<=":
          return order <= 0;
        case ">":
          return order > 0;
        case ">=":
          return order >= 0;
        default:
          return order === 0;
      }
    });
}

const listedSchema: z.ZodType<Listed> = z.lazy(() =>
  z.object({
    version: z.string().optional(),
    dependencies: z.record(z.string(), listedSchema).optional(),
  }),
);
type Listed = { version?: string | undefined; dependencies?: Record<string, Listed> | undefined };

/** The kinds of dependency a project lists in `pnpm list --json`, each under its own key. */
const KINDS = ["dependencies", "devDependencies", "optionalDependencies"] as const;

const depsSchema = z.record(z.string(), listedSchema).optional();

/**
 * Every copy `pnpm list --json` names, with the path of dependencies that brings it in: a project's
 * own devDependencies (electron-builder, which brings tar) included, when it lists them.
 */
export function copiesIn(pnpmListJson: string): Copy[] {
  const projects = z
    .array(
      z.object({
        name: z.string().optional(),
        dependencies: depsSchema,
        devDependencies: depsSchema,
        optionalDependencies: depsSchema,
      }),
    )
    .parse(JSON.parse(pnpmListJson));
  const copies: Copy[] = [];
  const walk = (deps: Record<string, Listed> | undefined, path: string) => {
    for (const [name, listed] of Object.entries(deps ?? {})) {
      const here = `${path} > ${name}`;
      if (listed.version !== undefined) copies.push({ name, version: listed.version, path: here });
      walk(listed.dependencies, here);
    }
  };
  for (const project of projects) {
    for (const kind of KINDS) walk(project[kind], project.name ?? "(a project)");
  }
  return copies;
}

/** What {@link checkIgnores} found: the failures, the warnings, and what it checked. */
export type Findings = {
  readonly failures: readonly string[];
  readonly warnings: readonly string[];
  readonly checked: string;
};

/**
 * Each ignored advisory against the copies the app ships (`shipped`: its production dependencies,
 * `bundled`: the packages the build lists) and every installed copy (`installed`).
 */
export function checkIgnores(
  advisories: readonly Advisory[],
  shipped: readonly Copy[],
  bundled: readonly Copy[] | undefined,
  installed: readonly Copy[],
): Findings {
  const failures: string[] = [];
  const warnings: string[] = [];
  const names = new Set<string>();
  for (const { id, affected } of advisories) {
    let anyVulnerable = false;
    for (const { name, range } of affected) {
      names.add(name);
      const vulnerable = (copy: Copy) => copy.name === name && inRange(copy.version, range);
      for (const copy of shipped.filter(vulnerable)) {
        failures.push(
          `${id}: ${name}@${copy.version} (${range}) is a production dependency of the app: ${copy.path}`,
        );
      }
      for (const copy of (bundled ?? []).filter(vulnerable)) {
        failures.push(
          `${id}: ${name}@${copy.version} (${range}) is in what the build says the app ships`,
        );
      }
      if (installed.some(vulnerable)) anyVulnerable = true;
    }
    if (!anyVulnerable) {
      warnings.push(
        `${id}: no installed copy is in its vulnerable range any more: its ignore entry can come out`,
      );
    }
  }
  const where =
    bundled === undefined
      ? "the app's production dependencies (no --notices: its bundles weren't checked)"
      : `the app's production dependencies or the ${bundled.length} packages the build says it ships`;
  return {
    failures,
    warnings,
    checked: `${advisories.length} ignored advisories, about ${[...names].toSorted().join(", ")}: no vulnerable copy in ${where}.`,
  };
}

/** {@link Run} on the real commands, which fail on a failing command. */
const realRun: Run = (command, args) => {
  const options = {
    encoding: "utf8" as const,
    stdio: ["ignore", "pipe", "pipe"] satisfies StdioOptions,
    maxBuffer: 64 * 1024 * 1024,
  };
  // pnpm is a script on Windows, which only a shell runs: one command line of this file's own
  // fixed words, nothing from outside.
  return command === "pnpm"
    ? execSync(`pnpm ${args.join(" ")}`, options)
    : execFileSync(command, args, options);
};

if (import.meta.main) {
  try {
    const at = process.argv.indexOf("--notices");
    const notices = at === -1 ? undefined : process.argv[at + 1];
    const ids = parseIgnoredGhsas(readFileSync("pnpm-workspace.yaml", "utf8"));
    const advisories = ids.map((id) => readAdvisory(id, realRun));
    const shipped = copiesIn(
      realRun("pnpm", [
        "--filter",
        "@webforge/desktop",
        "list",
        "--prod",
        "--depth",
        "Infinity",
        "--json",
      ]),
    );
    const installed = copiesIn(realRun("pnpm", ["list", "-r", "--depth", "Infinity", "--json"]));
    const bundled =
      notices === undefined
        ? undefined
        : readNotices(notices).map(({ name, version }) => ({
            name,
            version,
            path: "(the build's notices)",
          }));
    const { failures, warnings, checked } = checkIgnores(advisories, shipped, bundled, installed);
    for (const warning of warnings) console.warn(`Warning: ${warning}`);
    if (failures.length > 0) {
      console.error(
        [
          "An advisory the audit ignores for the build tools is in what the app ships (#1861):",
          ...failures.map((each) => `  ${each}`),
          "Its ignore entry in pnpm-workspace.yaml no longer holds: update or remove the package.",
        ].join("\n"),
      );
      process.exitCode = 1;
    } else {
      console.log(checked);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
