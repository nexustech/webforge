// Whether a CI run passed, for ci.yml's "CI passed", the one check `main` requires (#2910).
//
// A job this run needed has to have succeeded, and one it left out on purpose has to have been
// skipped. GitHub gives a job skipped by mistake (a wrong condition, a job it waits for that didn't
// run) the same "skipped" as one left out, so the jobs this run needed are worked out here, from
// what the `changes` job decided. {@link EXPECTED} is each job's own `if` in ci.yml: a test checks
// that they agree, whatever `changes` decides.
//
// Usage: node tools/src/ci-passed.ts, with NEEDS (`toJSON(needs)`) and FULL_CI (the repository
// variable FULL_CI_ENABLED). It prints each job's result, and exits 1 when one is wrong.
//
// It uses Node's own modules only, as nothing is installed before it.

/** What a run decided: `changes`' outputs, and whether Windows and macOS are switched on. */
export interface Decided {
  readonly outputs: Readonly<Record<string, string>>;
  readonly fullCi: boolean;
}

const on =
  (output: string) =>
  ({ outputs }: Decided): boolean =>
    outputs[output] === "true";
const [run, unit, e2e] = [on("run"), on("unit"), on("e2e")];
const [light, full, macosOnly] = [on("light"), on("full"), on("macos-only")];
/** Linux's E2E jobs: left out of macOS's own run (#3084). */
const linuxE2e = (decided: Decided): boolean => e2e(decided) && !macosOnly(decided);

/** Whether a run needs each job "CI passed" waits for, by the job's id in ci.yml. */
export const EXPECTED: Readonly<Record<string, (decided: Decided) => boolean>> = {
  changes: () => true,
  audit: on("audit"),
  help: on("help"),
  secrets: on("secrets"),
  scaffolds: on("scaffolds"),
  check: on("check"),
  unit,
  // It merges what the unit tests' shards measured.
  coverage: (decided) => run(decided) && unit(decided),
  bench: on("bench"),
  "e2e-linux": linuxE2e,
  "e2e-linux-export": linuxE2e,
  e2e: (decided) => decided.fullCi && e2e(decided) && !light(decided),
  // It opens the site `e2e-linux-export` exports, so it's skipped with it.
  "export-browsers": (decided) => on("all-browsers")(decided) && linuxE2e(decided),
  visual: on("storybook"),
  package: (decided) => decided.fullCi && run(decided) && !light(decided),
  "file-transfer": on("transfer"),
  perf: (decided) => decided.fullCi && full(decided),
};

/** What's wrong with the jobs' `results`: nothing when the run passed. */
export function wrong(results: Readonly<Record<string, string>>, decided: Decided): string[] {
  const names = new Set([...Object.keys(EXPECTED), ...Object.keys(results)]);
  return [...names].flatMap((name) => {
    const expected = EXPECTED[name];
    const result = results[name] ?? "missing";
    if (expected === undefined) return [`${name}: ci-passed.ts doesn't know this job`];
    if (expected(decided)) {
      return result === "success" ? [] : [`${name}: ${result}, and this run needs it`];
    }
    return result === "skipped" ? [] : [`${name}: ${result}, though this run leaves it out`];
  });
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** `toJSON(needs)` as each job's result, and `changes`' outputs. */
export function readNeeds(json: string): {
  readonly results: Record<string, string>;
  readonly outputs: Record<string, string>;
} {
  const needs: unknown = JSON.parse(json);
  if (!isObject(needs)) throw new Error("NEEDS isn't the jobs' results");
  const results = Object.fromEntries(
    Object.entries(needs).map(([name, job]) => [
      name,
      isObject(job) && typeof job.result === "string" ? job.result : "missing",
    ]),
  );
  const { changes } = needs;
  const given = isObject(changes) && isObject(changes.outputs) ? changes.outputs : {};
  const outputs = Object.fromEntries(
    Object.entries(given).map(([name, value]) => [name, String(value)]),
  );
  return { results, outputs };
}

if (import.meta.main) {
  const { results, outputs } = readNeeds(process.env.NEEDS ?? "");
  const decided: Decided = { outputs, fullCi: process.env.FULL_CI === "true" };
  for (const [name, result] of Object.entries(results)) console.log(`${name}: ${result}`);
  if (light(decided)) {
    console.log(
      `::notice::A merge queue run, on Linux only: Windows was left out on purpose, as ${outputs["light-why"]}.`,
    );
  }
  const found = wrong(results, decided);
  for (const line of found) console.log(`::error::${line}`);
  if (found.length > 0) process.exitCode = 1;
}
