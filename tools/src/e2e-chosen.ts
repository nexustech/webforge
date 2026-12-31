// Runs chosen E2E test files in CI (#3037), for ci.yml's "Chosen E2E" job, which built the app:
//
// - Named by hand (`gh workflow run ci.yml -f only=e2e -f specs="app/a.spec.ts …"`, which
//   `pnpm e2e:github` starts): as many times as asked, the app slowed as asked.
// - The test files a ready pull request adds or changes. On Linux, over and over with the app
//   slowed: a test that passes once and fails now and then is found before it merges. On macOS,
//   once at its normal speed, as a pull request's other E2E jobs don't run there.
//
// On a pull request it has a time limit, and never fails for want of time: what it left out, or
// didn't finish, is said in a notice and in the run's summary. By hand it fails when stopped.
//
// It takes everything from the environment, never from its arguments, and starts Playwright with a
// list of arguments, never through a shell: a file's name comes from whoever opened the pull
// request. A name counts only if it's exactly one of the test files on disk.
//
//   CHOSEN   the files, a JSON list of paths, from `e2e/` or from the repository's root
//   BY_HAND  `true` when named by hand; then REPEAT and SLOWED, whole numbers
//   BROWSERS the browsers installed, which open the exported sites (Edge as well on Windows)
//
// This file has no relative imports so Node can run it directly with type stripping.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { appendStepSummary, workflowCommand } from "@webforge/test-run/workflow-commands";
import {
  isFitRound,
  readDurations,
  SUITE_MINUTES,
  type System,
  specsIn,
  systemOf,
} from "@webforge/tools/e2e-groups";
import { messageOf } from "@webforge/tools/lib/run";
import { z } from "zod";

/** How long a pull request's first round may take, and what its rounds have to fit in, in minutes. */
const ROUNDS_MINUTES = 12;
/** The most rounds a pull request's files get. */
export const MOST_ROUNDS = 10;
/** The fewest rounds worth having: files are left out until this many should fit. */
const FEWEST_ROUNDS = 3;
/** The most time all the rounds of a pull request may take, the first included, in minutes. */
const ALL_ROUNDS_MINUTES = 20;
/** The most tests a run by hand may ask for, in minutes of their recorded times. */
const BY_HAND_MINUTES = 20;
/** What a file with no recorded time counts as, in seconds, for each browser that opens it. */
const UNKNOWN_SECONDS = 12;
/** How many times slower the app is in a pull request's rounds on Linux. */
const SLOWED = 3;
/** How much longer an app file takes with the app slowed, as measured (run 52623424967). */
const SLOWED_TAKES = 1.2;
/** What a run by hand may ask for. ci.yml's inputs offer the same (a test checks they agree). */
export const REPEATS = [1, 5, 10, 20] as const;
export const SPEEDS = [1, 2, 3] as const;

/** A path without what would mean something to a shell, a regular expression or a log. */
const PLAIN = /^(?:app|export)\/[\w-][\w./-]*\.spec\.ts$/;
const isApp = (file: string) => file.startsWith("app/");

/** The test files that can be chosen, by their path from `e2eDir`. */
export const choosable = (e2eDir: string): string[] => [
  ...specsIn(e2eDir, "app"),
  ...specsIn(e2eDir, "export"),
];

/**
 * `names`, each once, by its path from `e2e/`. Throws, naming each, when one isn't exactly one of
 * `files`: a file that isn't there, a pattern, or a name with anything odd in it.
 */
export function checkedNames(names: readonly string[], files: readonly string[]): string[] {
  const paths = names.map((name) => name.replace(/^e2e\//, ""));
  const wrong = paths.filter((path) => !PLAIN.test(path) || !files.includes(path));
  if (wrong.length > 0) {
    throw new Error(
      `Not a test file under e2e/app or e2e/export (letters, digits, "-", "_" and "." only, as in app/add.spec.ts), or, in a pull request, one \`main\` has renamed: merge \`main\`. Named: ${wrong.map((path) => JSON.stringify(path)).join(", ")}`,
    );
  }
  if (paths.length === 0) throw new Error("No test file is named.");
  return [...new Set(paths)];
}

/** How often a run by hand runs each test, and how many times slower the app is. */
export interface ByHand {
  readonly repeat: number;
  readonly slowed: number;
}

/** How long a round of a file should take, in seconds. */
export type Expected = (file: string) => number;

/** {@link Expected} from the recorded times, `slowed` times slower, in `browsers` browsers. */
export function expectedFrom(
  seconds: Readonly<Record<string, number>>,
  slowed: number,
  browsers: number,
): Expected {
  return (file) =>
    isApp(file)
      ? (seconds[file] ?? UNKNOWN_SECONDS) * (slowed > 1 ? SLOWED_TAKES : 1)
      : UNKNOWN_SECONDS * browsers;
}

const minutes = (seconds: number) => `${Math.round(seconds / 6) / 10} minutes`;

const total = (files: readonly string[], expected: Expected) =>
  files.reduce((sum, file) => sum + expected(file), 0);

/**
 * The files of `files` whose `rounds` rounds should fit in `minutes`, and those left out, the
 * longest first; with `keepOne`, the shortest is never left out.
 */
export function fitting(
  files: readonly string[],
  expected: Expected,
  { rounds, minutes, keepOne }: { rounds: number; minutes: number; keepOne: boolean },
): { run: string[]; left: string[] } {
  const longest = files.toSorted((a, b) => expected(b) - expected(a));
  const left: string[] = [];
  while (longest.length > (keepOne ? 1 : 0) && total(longest, expected) * rounds > minutes * 60) {
    left.push(...longest.splice(0, 1));
  }
  return { run: files.filter((file) => !left.includes(file)), left };
}

/**
 * Throws when a run by hand would be too long, by its files' recorded `seconds` on `system`, where
 * `browsers` browsers open the exported sites.
 */
export function checkLength(
  files: readonly string[],
  { repeat, slowed }: ByHand,
  seconds: Readonly<Record<string, number>>,
  browsers: number,
): void {
  const needed = total(files, expectedFrom(seconds, slowed, browsers)) * repeat;
  if (needed <= BY_HAND_MINUTES * 60) return;
  throw new Error(
    `That's about ${minutes(needed)} of tests, over the ${BY_HAND_MINUTES} one run takes: name fewer files, or repeat them less.`,
  );
}

/** How many rounds fit in all, once the first has taken `seconds`. */
export const roundsThatFit = (seconds: number): number =>
  Math.min(MOST_ROUNDS, Math.max(1, Math.floor((ROUNDS_MINUTES * 60) / Math.max(1, seconds))));

/** A test's runs: how many passed and failed, or were skipped or not finished. */
export interface Tally {
  readonly file: string;
  /** Its project, file and titles, as Playwright lists it. */
  readonly name: string;
  readonly passed: number;
  readonly failed: number;
  readonly skipped: number;
  readonly unfinished: number;
}

/** What one start of Playwright came to. */
export interface Outcome {
  readonly tests: readonly Tally[];
  /** It ran out of the time it was given. */
  readonly stopped: boolean;
  /** What went wrong outside any test. */
  readonly errors: readonly string[];
}

const testSchema = z.object({
  projectName: z.string(),
  status: z.enum(["expected", "unexpected", "flaky", "skipped"]),
  expectedStatus: z.string(),
  results: z.array(z.object({ status: z.string().optional() })),
});
const specSchema = z.object({ title: z.string(), file: z.string(), tests: z.array(testSchema) });
interface Suite {
  readonly title: string;
  readonly specs: z.infer<typeof specSchema>[];
  readonly suites?: Suite[] | undefined;
}
const suiteSchema: z.ZodType<Suite> = z.object({
  title: z.string(),
  specs: z.array(specSchema),
  suites: z.lazy(() => z.array(suiteSchema)).optional(),
});
const reportSchema = z.object({
  suites: z.array(suiteSchema),
  errors: z.array(z.object({ message: z.string().optional() })),
});

/** How one run of a test went. A test given its one retry (#1892), and passing then, passed. */
function went(test: z.infer<typeof testSchema>): "passed" | "failed" | "skipped" | "unfinished" {
  if (test.status === "unexpected") return "failed";
  if (test.status !== "skipped") return "passed";
  // Playwright calls a test it never got to, or was in when it was stopped, "skipped" as well.
  const skipped =
    test.expectedStatus === "skipped" || test.results.some(({ status }) => status === "skipped");
  return skipped ? "skipped" : "unfinished";
}

/** The tallies of `tests`, those of the same name as one. */
function together(tests: readonly Tally[]): Tally[] {
  const found = new Map<string, Tally>();
  for (const test of tests) {
    const had = found.get(test.name);
    found.set(
      test.name,
      had === undefined
        ? test
        : {
            ...test,
            passed: had.passed + test.passed,
            failed: had.failed + test.failed,
            skipped: had.skipped + test.skipped,
            unfinished: had.unfinished + test.unfinished,
          },
    );
  }
  return [...found.values()];
}

/** Playwright's own words when a run reaches `--global-timeout`, whichever step it was in. */
const TIMED_OUT = /Timed out waiting [\d.]+m?s for the .+ to run/;

/** With less than this left, in seconds, a start would end while it loads its files. */
const LEAST_SECONDS = 15;

/** What Playwright's JSON report says. */
export function readReport(json: string): Outcome {
  const report = reportSchema.parse(JSON.parse(json));
  const tests: Tally[] = [];
  const walk = (suite: Suite, titles: readonly string[]) => {
    for (const { title, file, tests: runs } of suite.specs) {
      const path = file.replaceAll("\\", "/");
      for (const run of runs) {
        const how = went(run);
        tests.push({
          file: path,
          name: [`[${run.projectName}]`, path, ...titles, title].join(" › ").replace(/\s+/g, " "),
          passed: Number(how === "passed"),
          failed: Number(how === "failed"),
          skipped: Number(how === "skipped"),
          unfinished: Number(how === "unfinished"),
        });
      }
    }
    for (const inner of suite.suites ?? []) walk(inner, [...titles, inner.title]);
  };
  // The outermost suite is the file itself.
  for (const suite of report.suites) walk(suite, []);
  const messages = report.errors.map(({ message = "An error with no message" }) => message);
  return {
    tests: together(tests),
    stopped: messages.some((message) => TIMED_OUT.test(message)),
    errors: messages.filter((message) => !TIMED_OUT.test(message)),
  };
}

const FAILED = "Failed ";

/** The line the job's log has for a test that failed, which `pnpm e2e:github` reads back. */
export const failedLine = ({ name, passed, failed }: Tally): string =>
  `${FAILED}${failed} of ${failed + passed}: ${name}`;

/** The tests a job's log says failed, and how often, as {@link failedLine} writes them. */
export const readFailedLines = (lines: readonly string[]): string[] => [
  ...new Set(lines.filter((line) => /^Failed \d+ of \d+: \[/.test(line))),
];

/** One start of Playwright. */
export interface Start {
  /** What it is, which names its reports: `first-app`, `later-export`. */
  readonly name: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

/** What {@link runChosen} works with: the real ones, or a test's. */
export interface Io {
  readonly files: readonly string[];
  /** Runs Playwright, giving its JSON report, or none when it left none, and how it exited. */
  readonly playwright: (start: Start) => { report: string | undefined; code: number | null };
  readonly now: () => number;
  readonly log: (line: string) => void;
  readonly summary: (markdown: string) => void;
}

/** What to run, as the job's environment says. */
export interface Asked {
  readonly names: readonly string[];
  readonly system: System;
  /** What opens the exported sites, as Playwright's `export-…` projects name it. */
  readonly browsers: readonly string[];
  /** Named by hand; a pull request's files otherwise. */
  readonly byHand?: ByHand;
  /** Each app file's recorded seconds on `system`. */
  readonly seconds: Readonly<Record<string, number>>;
}

/** Playwright takes a file as a regular expression over its whole path. */
const pattern = (file: string) => `/e2e/${file.replaceAll(".", "\\.")}$`;

/** The first round, or every round asked for by hand; and a pull request's later ones. */
type Round = "first" | "later";

/** The starts of Playwright that run `files` `repeat` times: the app's, then the exported sites'. */
function starts(
  files: readonly string[],
  asked: Pick<Asked, "browsers" | "system">,
  { repeat, slowed, round }: { repeat: number; slowed: number; round: Round },
): Start[] {
  const app = files.filter(isApp);
  const exported = files.filter((file) => !isApp(file));
  const start = (
    kind: "app" | "export",
    projects: readonly string[],
    own: readonly string[],
    env: Readonly<Record<string, string>>,
  ): Start => ({
    name: `${round}-${kind}`,
    args: [
      ...projects.map((project) => `--project=${project}`),
      `--repeat-each=${repeat}`,
      // The first round's exported sites are still there, and take a minute to export.
      ...(kind === "export" && round === "later" ? ["--no-deps"] : []),
      ...own.map(pattern),
    ],
    env,
  });
  return [
    ...(app.length > 0
      ? [start("app", ["app"], app, { WEBFORGE_E2E_CPU_SLOWDOWN: String(slowed) })]
      : []),
    ...(exported.length > 0
      ? [
          start(
            "export",
            // Not `export-setup` by name: as what the others depend on, it runs once, not `repeat` times.
            asked.browsers.map((browser) => `export-${browser}`),
            exported,
            {
              // Minutes of exporting that only this file's tests open.
              WEBFORGE_EXPORT_TEMPLATES: exported.includes("export/templates.spec.ts") ? "1" : "0",
              // As the other E2E jobs have it there (#2043, #2667).
              ...(asked.system === "linux" ? {} : { DEBUG: "pw:browser" }),
            },
          ),
        ]
      : []),
  ];
}

const list = (files: readonly string[]) => files.join(", ");

/** Puts a note on the run's page, and in its summary. */
type Say = (kind: "error" | "notice", title: string, message: string) => void;

/** The files of a pull request's own that have the time to run, saying which don't. */
function filesThatFit(
  named: readonly string[],
  { repeating, expected, say }: { repeating: boolean; expected: Expected; say: Say },
): string[] {
  // Each is a window's size and appearance, minutes long.
  const fitRounds = repeating ? named.filter(isFitRound) : [];
  if (fitRounds.length > 0) {
    say(
      "notice",
      "dialog-fit isn't repeated",
      `Each of its files takes minutes, so these had their usual run alone: ${list(fitRounds)}. To repeat one: pnpm e2e:github ${fitRounds[0]} --repeat 5 --slowed 3`,
    );
  }
  const { run, left } = fitting(
    named.filter((file) => !fitRounds.includes(file)),
    expected,
    { rounds: repeating ? FEWEST_ROUNDS : 1, minutes: ROUNDS_MINUTES, keepOne: !repeating },
  );
  if (left.length > 0) {
    say(
      "notice",
      repeating ? "Test files not repeated" : "Test files not run on macOS",
      repeating
        ? `${FEWEST_ROUNDS} rounds of these don't fit in ${ROUNDS_MINUTES} minutes with the rest, so they had their usual run alone: ${list(left)}. To repeat one: pnpm e2e:github <file> --repeat 5 --slowed 3`
        : `These don't fit in ${ROUNDS_MINUTES} minutes with the rest, so they next run on macOS at night: ${list(left)}. To run one now: pnpm e2e:github <file> --os macos`,
    );
  }
  return run;
}

/** Runs what's asked, says how it went, and gives whether the job passes. */
export function runChosen(asked: Asked, io: Io): boolean {
  const { byHand, system } = asked;
  const say: Say = (kind, title, message) => {
    io.log(workflowCommand(kind, title, message));
    io.summary(`**${title}.** ${message.replaceAll("\n", "  \n")}\n`);
  };
  const named = checkedNames(asked.names, io.files);
  const repeating = byHand === undefined && system === "linux";
  const slowed = byHand?.slowed ?? (repeating ? SLOWED : 1);
  const expected = expectedFrom(asked.seconds, slowed, asked.browsers.length);

  /** One round, or several at once, within `limit` seconds. */
  const play = (files: readonly string[], repeat: number, round: Round, limit: number) => {
    const until = io.now() + limit * 1000;
    const outcomes = starts(files, asked, { repeat, slowed, round }).map((start): Outcome => {
      const left = Math.floor(until - io.now());
      if (left < LEAST_SECONDS * 1000) return { tests: [], stopped: true, errors: [] };
      const { report, code } = io.playwright({
        ...start,
        args: [`--global-timeout=${left}`, ...start.args],
      });
      if (report === undefined) {
        return { tests: [], stopped: false, errors: ["Playwright left no report: read the log."] };
      }
      const outcome = readReport(report);
      const explained =
        outcome.stopped || outcome.errors.length > 0 || outcome.tests.some((t) => t.failed > 0);
      return code === 0 || explained
        ? outcome
        : { ...outcome, errors: [`Playwright ended with code ${code}: read the log.`] };
    });
    return {
      tests: together(outcomes.flatMap(({ tests }) => tests)),
      stopped: outcomes.some(({ stopped }) => stopped),
      errors: outcomes.flatMap(({ errors }) => errors),
    };
  };

  if (byHand !== undefined) checkLength(named, byHand, asked.seconds, asked.browsers.length);
  const files = byHand === undefined ? filesThatFit(named, { repeating, expected, say }) : named;
  if (files.length === 0) return true;

  const began = io.now();
  const spent = () => (io.now() - began) / 1000;
  io.log(`Running ${list(files)}`);
  const first = play(
    files,
    byHand?.repeat ?? 1,
    "first",
    (byHand === undefined ? ROUNDS_MINUTES : SUITE_MINUTES[system]) * 60,
  );
  const goesOn = repeating && !first.stopped && first.errors.length === 0;
  const more = goesOn ? roundsThatFit(spent()) - 1 : 0;
  if (more > 0) io.log(`The first round took ${minutes(spent())}: ${more} more.`);
  const later =
    more > 0 ? play(files, more, "later", ALL_ROUNDS_MINUTES * 60 - spent()) : undefined;
  const rounds = (byHand?.repeat ?? 1) + more;
  const tests = together([...first.tests, ...(later?.tests ?? [])]);
  const errors = [...first.errors, ...(later?.errors ?? [])];

  const failed = tests.filter((test) => test.failed > 0);
  for (const test of failed) io.log(failedLine(test));
  const of = (file: string) => tests.filter((test) => test.file === file);
  // With tests that failed, or Playwright's own errors, the rest may never have had their turn.
  if (failed.length === 0 && errors.length === 0) {
    const none = first.stopped ? [] : files.filter((file) => of(file).length === 0);
    if (none.length > 0) errors.push(`No test was found in ${list(none)}.`);
    const skipped = files.filter(
      (file) => of(file).length > 0 && of(file).every((test) => test.skipped > 0),
    );
    if (skipped.length > 0) {
      const message = `Every test is skipped on ${system} in ${list(skipped)}, so nothing was tried.`;
      if (byHand === undefined) say("notice", "Test files skipped", message);
      else errors.push(message);
    }
  }

  if (failed.length > 0) {
    const again = [...new Set(failed.map(({ file }) => file))].filter((file) =>
      files.includes(file),
    );
    const os = system === "linux" ? "" : ` --os ${system}`;
    const how = repeating || slowed > 1 ? ` --repeat 10 --slowed ${slowed}` : "";
    say(
      "error",
      failed.length === 1 ? "A test failed" : `${failed.length} tests failed`,
      [
        ...failed.map(failedLine),
        ...(repeating
          ? [
              `The app was slowed ${SLOWED} times on purpose. A test that fails some of its rounds is an unreliable test, and passing on a re-run doesn't mend it: fix it, or the fault it found.`,
            ]
          : []),
        `To try again: pnpm e2e:github ${again.join(" ")}${os}${how}`,
      ].join("\n"),
    );
  }
  for (const error of errors) say("error", "The chosen tests didn't run as they should", error);

  if (first.stopped) {
    const unfinished = files.filter(
      (file) => of(file).length === 0 || of(file).some((test) => test.unfinished > 0),
    );
    if (byHand !== undefined) {
      say(
        "error",
        "Stopped at the time limit",
        `The tests didn't finish in ${SUITE_MINUTES[system]} minutes: ${list(unfinished)}. Name fewer files, or repeat them less.`,
      );
      return false;
    }
    if (failed.length === 0) {
      say(
        "notice",
        repeating ? "Test files not repeated" : "Test files not finished on macOS",
        repeating
          ? `The first round didn't finish in ${ROUNDS_MINUTES} minutes, so these files weren't repeated: ${list(files)}`
          : `These didn't finish in ${ROUNDS_MINUTES} minutes, and next run on macOS at night: ${list(unfinished)}`,
      );
    }
  }
  const passed = failed.length === 0 && errors.length === 0;
  if (passed && !first.stopped) {
    // Not the exported sites' setup, which runs once.
    const runs = tests
      .filter((test) => files.includes(test.file) && test.passed > 0)
      .map((test) => test.passed);
    const fewest = runs.length === 0 ? 0 : Math.min(...runs);
    const times = later?.stopped
      ? `${fewest} to ${rounds} rounds, stopped at ${ALL_ROUNDS_MINUTES} minutes`
      : rounds === 1
        ? "1 round"
        : `${rounds} rounds`;
    say(
      "notice",
      "Chosen tests",
      `${runs.length} tests passed, ${times}${slowed > 1 && files.some(isApp) ? `, the app ${slowed} times slower` : ""}: ${list(files)}`,
    );
  }
  return passed;
}

/** `repeat` and `slowed`, when a run by hand offers them. */
export function byHandOf(repeat: number, slowed: number): ByHand {
  if (!REPEATS.some((n) => n === repeat)) throw new Error(`repeat takes ${REPEATS.join(", ")}.`);
  if (!SPEEDS.some((n) => n === slowed)) throw new Error(`slowed takes ${SPEEDS.join(", ")}.`);
  return { repeat, slowed };
}

/** What the job's environment asks for. */
export function readAsked(
  env: Readonly<Record<string, string | undefined>>,
): Omit<Asked, "seconds"> {
  const system = systemOf(env.RUNNER_OS ?? "");
  if (system === undefined) throw new Error("RUNNER_OS isn't Linux, Windows or macOS.");
  const names = z.array(z.string()).parse(JSON.parse(env.CHOSEN ?? "[]"));
  const installed = (env.BROWSERS ?? "").split(" ").filter((name) => name !== "");
  // Edge comes with Windows.
  const browsers = system === "windows" ? [...installed, "msedge"] : installed;
  if (env.BY_HAND !== "true") return { names, system, browsers };
  const repeat = Number(env.REPEAT);
  const speed = Number(env.SLOWED);
  return { names, system, browsers, byHand: byHandOf(repeat, speed) };
}

if (import.meta.main) {
  const e2e = resolve(import.meta.dirname, "../../e2e");
  try {
    const asked = readAsked(process.env);
    const passed = runChosen(
      { ...asked, seconds: readDurations().seconds[asked.system] },
      {
        files: choosable(e2e),
        playwright: ({ name, args, env }) => {
          // Each start's reports beside the others', all in the folder the job uploads.
          const reports = join(e2e, "playwright-report", name);
          const results = `${reports}.json`;
          rmSync(results, { force: true });
          const { status } = spawnSync(
            process.execPath,
            [join(e2e, "node_modules/@playwright/test/cli.js"), "test", ...args],
            {
              cwd: e2e,
              stdio: "inherit",
              env: {
                ...process.env,
                ...env,
                PLAYWRIGHT_HTML_OUTPUT_DIR: reports,
                WEBFORGE_E2E_RESULTS: results,
              },
            },
          );
          const report = existsSync(results) ? readFileSync(results, "utf8") : undefined;
          return { report, code: status };
        },
        now: Date.now,
        log: (line) => console.log(line),
        summary: appendStepSummary,
      },
    );
    if (!passed) process.exitCode = 1;
  } catch (error) {
    console.log(workflowCommand("error", "Chosen E2E", messageOf(error)));
    process.exitCode = 1;
  }
}
