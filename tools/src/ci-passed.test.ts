import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { type Decided, EXPECTED, queueNotice, readNeeds, wrong } from "./ci-passed.js";
import { REPEATS, SPEEDS } from "./e2e-chosen.js";
import { LAST_JOB as CHOSEN_LAST_JOB } from "./e2e-github.js";
import { SYSTEMS } from "./e2e-groups.js";
import { CI_PASSED, FULL_JOB } from "./full-pass.js";
import { ciJobs, needsOf, stepOf } from "./lib/ci-jobs.test-helper.js";
import { WINDOWS_JOB } from "./queue-run.js";
import { ARTIFACT, LAST_JOB } from "./visual-github.js";

const read = (path: string) =>
  readFileSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)), "utf8");
const ci = read(".github/workflows/ci.yml");
const jobs = ciJobs(ci);

const decided = (on: readonly string[], fullCi = true): Decided => ({
  outputs: Object.fromEntries(on.map((name) => [name, "true"])),
  fullCi,
});

/** Each job's result in a run that went as `run` decided. */
const asDecided = (run: Decided) =>
  Object.fromEntries(
    Object.entries(EXPECTED).map(([name, needed]) => [name, needed(run) ? "success" : "skipped"]),
  );

/** A job's `if`: comparisons with a string joined by &&, all this reads. */
function ifOf(name: string): (run: Decided) => boolean {
  const text = /\n {4}if: (.+)\n/.exec(jobs.get(name) ?? "")?.[1];
  if (text === undefined) throw new Error(`${name} has no if`);
  const terms = text.split(" && ").map((term) => {
    const found = /^(vars\.FULL_CI_ENABLED|needs\.changes\.outputs\.([\w-]+)) (==|!=) 'true'$/.exec(
      term,
    );
    if (found === null) throw new Error(`Can't read ${name}'s "${term}"`);
    const [, , output, sign] = found;
    return (run: Decided) => {
      const value = output === undefined ? run.fullCi : run.outputs[output] === "true";
      return value === (sign === "==");
    };
  });
  return (run) => terms.every((term) => term(run));
}

describe("the jobs a run needs", () => {
  it("are those each job's own `if` in ci.yml runs, whatever `changes` decides", () => {
    const names = Object.keys(EXPECTED).filter((name) => name !== "changes");
    const rules = new Map(names.map((name) => [name, ifOf(name)]));
    /** Whether ci.yml runs a job: its `if`, and every job it waits for having run. */
    const runs = (name: string, run: Decided): boolean =>
      name === "changes" ||
      ((rules.get(name)?.(run) ?? false) && needsOf(jobs.get(name)).every((n) => runs(n, run)));
    const outputs = [
      ...[
        "run",
        "check",
        "unit",
        "e2e",
        "light",
        "code-only",
        "full",
        "macos-only",
        "all-browsers",
      ],
      ...["storybook", "audit", "help", "secrets", "scaffolds", "bench", "transfer", "e2e-chosen"],
    ];
    for (let bits = 0; bits < 2 ** (outputs.length + 1); bits++) {
      const run = decided(
        outputs.filter((_, at) => (bits >> at) & 1),
        ((bits >> outputs.length) & 1) === 1,
      );
      const differ = names.filter((name) => EXPECTED[name]?.(run) !== runs(name, run));
      if (differ.length > 0) expect({ run, differ }).toEqual({ run, differ: [] });
    }
  });

  it("are read from outputs `changes` has", () => {
    const changes = jobs.get("changes") ?? "";
    for (const [, name] of ci.matchAll(/needs\.changes\.outputs\.([\w-]+)/g)) {
      expect(changes).toContain(`\n      ${name}: \${{ steps.`);
    }
  });

  it("and what is said of a queue's run are read from outputs `changes` has (#3168)", () => {
    const names = [...read("tools/src/ci-passed.ts").matchAll(/\bon\("([\w-]+)"\)/g)].map(
      (m) => m[1],
    );
    expect(names).toContain("code-only");
    for (const name of [...names, "light-why"]) {
      expect(jobs.get("changes")).toContain(`\n      ${name}: \${{ steps.`);
    }
  });

  it("are the ones `CI passed` waits for", () => {
    expect(needsOf(jobs.get("passed")).toSorted()).toEqual(Object.keys(EXPECTED).toSorted());
  });
});

describe("CI passed", () => {
  const pullRequest = decided(["run", "check", "unit", "e2e", "help"]);
  const light = decided(["run", "check", "unit", "e2e", "help", "light"]);

  const quick = decided(["check", "unit"]);

  it("passes a run that went as decided: a pull request's, a light one, a docs-only one, a quick one", () => {
    for (const run of [
      pullRequest,
      light,
      decided([]),
      decided(["run", "check", "unit"], false),
      quick,
    ]) {
      expect(wrong(asDecided(run), run)).toEqual([]);
    }
    expect(asDecided(light)).toMatchObject({ e2e: "skipped", package: "skipped", unit: "success" });
  });

  it.each(["failure", "cancelled", "skipped"])("fails when a job it needs is %s", (result) => {
    expect(wrong({ ...asDecided(pullRequest), e2e: result }, pullRequest)).toEqual([
      `e2e: ${result}, and this run needs it`,
    ]);
  });

  it("fails when a job it needs is missing, or is one it doesn't know", () => {
    const { unit: _, ...without } = asDecided(pullRequest);
    expect(wrong(without, pullRequest)).toEqual(["unit: missing, and this run needs it"]);
    expect(wrong({ ...asDecided(pullRequest), extra: "success" }, pullRequest)).toEqual([
      "extra: ci-passed.ts doesn't know this job",
    ]);
  });

  it("fails when `changes` failed, which leaves every other job skipped", () => {
    const nothing = decided([]);
    expect(wrong({ ...asDecided(nothing), changes: "failure" }, nothing)).toEqual([
      "changes: failure, and this run needs it",
    ]);
  });

  it("fails when a job left out ran and failed", () => {
    expect(wrong({ ...asDecided(light), e2e: "failure" }, light)).toEqual([
      "e2e: failure, though this run leaves it out",
    ]);
  });

  it("reads what GitHub gives", () => {
    const json = JSON.stringify({
      changes: { result: "success", outputs: { run: "true", light: "false" } },
      unit: { result: "skipped", outputs: {} },
      odd: {},
    });
    expect(readNeeds(json)).toEqual({
      results: { changes: "success", unit: "skipped", odd: "missing" },
      outputs: { run: "true", light: "false" },
    });
    expect(() => readNeeds("null")).toThrow("NEEDS");
  });
});

describe("the names the scripts look for in ci.yml", () => {
  it("has CI passed, and Windows' timings, the mark of a full run", () => {
    expect(jobs.get("passed")).toContain(`|| '${CI_PASSED}' }}\n`);
    expect(FULL_JOB).toBe("Performance (windows-latest)");
    const perf = jobs.get("perf") ?? "";
    expect(perf).toContain(`\n    name: Performance (\${{ matrix.os }})\n`);
    expect(perf).toContain("\n        os: [windows-latest, macos-latest]\n");
    expect(EXPECTED.perf?.(decided(["run", "check", "e2e"]))).toBe(false);
    expect(EXPECTED.perf?.(decided(["full"], false))).toBe(false);
  });

  it("has Windows' packaged app, the mark of a pull request's full run", () => {
    expect(WINDOWS_JOB).toBe("Packaged app (windows-latest)");
    expect(jobs.get("package")).toContain(`\n    name: Packaged app (\${{ matrix.os }})\n`);
  });

  it("acts on the queue's answer only while QUEUE_LINUX_ONLY is true, from main's script", () => {
    const changes = jobs.get("changes") ?? "";
    expect(changes).toContain(
      `LIGHT: \${{ vars.QUEUE_LINUX_ONLY == 'true' && steps.queue.outcome == 'success' && steps.queue.outputs.light == 'true' }}`,
    );
    expect(changes).toContain(
      `\n          CODE_ONLY: \${{ vars.QUEUE_CODE_ONLY == 'true' && steps.queue.outputs.code-only == 'true' }}\n`,
    );
    expect(changes).toContain("github.event.sender.login == 'github-actions[bot]'");
    expect(changes).toMatch(/id: queue-main[\s\S]+?ref: main\n[\s\S]+?id: queue\n/);
  });

  it("has the release pull request run everything", () => {
    expect(ci).toContain('if [[ "$HEAD_REF" == release-please--* ]]; then everything true; fi');
  });
});

describe("the merge queue's light runs", () => {
  const RUNS = "https://github.com/o/r/actions/runs";
  const why = "it adds only main to 0123abcde, whose full run 42 passed, Windows included";
  const rests = (run: Decided): Decided => ({
    ...run,
    outputs: { ...run.outputs, "light-why": why },
  });
  const codeOnly = rests(decided(["run", "check", "unit", "help", "light", "code-only"]));

  it("need the code checks, the unit tests and the help check alone while code-only (#3168)", () => {
    const needed = Object.keys(EXPECTED).filter((name) => EXPECTED[name]?.(codeOnly));
    expect(needed).toEqual(["changes", "help", "check", "unit", "coverage"]);
    expect(wrong(asDecided(codeOnly), codeOnly)).toEqual([]);
    for (const result of ["success", "failure"]) {
      expect(wrong({ ...asDecided(codeOnly), "e2e-linux": result }, codeOnly)).toEqual([
        `e2e-linux: ${result}, though this run leaves it out`,
      ]);
    }
  });

  it("say a code-only run was one, each job it left out and the full run it rests on", () => {
    expect(queueNotice(codeOnly, RUNS)).toBe(
      `A merge queue run of the code checks, the unit tests and the help check alone, as ${why}. Not run: audit, secrets, scaffolds, bench, e2e-linux, e2e-linux-export, e2e, e2e-chosen, export-browsers, visual, package, file-transfer, perf. The full run had those this pull request needs. The full run: ${RUNS}/42`,
    );
  });

  it("say another was on Linux only", () => {
    const light = rests(decided(["run", "check", "unit", "e2e", "help", "light"]));
    expect(queueNotice(light, RUNS)).toBe(
      `A merge queue run, on Linux only: Windows was left out on purpose, as ${why}. The full run: ${RUNS}/42`,
    );
  });

  it("are the only ones it speaks of", () => {
    const run = rests(decided(["run", "check", "unit", "e2e", "help"]));
    expect(queueNotice(run, RUNS)).toBeUndefined();
  });

  it("find the full run in queue-run.ts's own words", () => {
    expect(read("tools/src/queue-run.ts")).toContain(`whose full run \${run.id} passed`);
  });
});

describe("a quick run, from Run workflow", () => {
  it("runs Check and the unit tests, and nothing else but what decides and what sums up", () => {
    const quick = decided(["check", "unit"]);
    const needed = Object.keys(EXPECTED).filter((name) => EXPECTED[name]?.(quick));
    expect(needed).toEqual(["changes", "check", "unit"]);
  });

  it("never cancels a full run of its branch, or the nightly one", () => {
    expect(ci).toContain(
      `\n  group: ci-\${{ github.ref }}\${{ inputs.only && inputs.only != 'everything' && format('-{0}', inputs.only) || '' }}\${{ inputs.only == 'e2e' && format('-{0}', inputs.os) || '' }}\n`,
    );
  });

  it("never gives `CI passed`: a skipped check of that name could count too", () => {
    expect(jobs.get("passed")).toContain(
      `\n    name: \${{ inputs.only == 'quick' && 'Quick checks passed' || inputs.only == 'screenshots' && '${LAST_JOB}' || inputs.only == 'macos' && 'macOS passed' || inputs.only == 'e2e' && '${CHOSEN_LAST_JOB}' || 'CI passed' }}\n`,
    );
    expect(jobs.get("passed")).toContain("\n    if: always()\n");
  });
});

describe("each choice Run workflow gives, but everything", () => {
  const options = /\n {8}options: \[(.+)\]\n/.exec(ci)?.[1]?.split(", ") ?? [];
  const partial = options.filter((option) => option !== "everything");

  // Without its own, a choice would get `CI passed`. Its group is named after it (above).
  it.each(partial)("%s has a last job's name of its own", (option) => {
    const chosen = `inputs.only == '${option}' && '`;
    expect(/\n {4}name: (.+)\n/.exec(jobs.get("passed") ?? "")?.[1]).toContain(chosen);
  });

  it("is one of the four there are", () => {
    expect(partial).toEqual(["quick", "screenshots", "macos", "e2e"]);
  });
});

describe("macOS's jobs alone, from Run workflow (#3084)", () => {
  const macos = decided(["macos-only", "run", "unit", "e2e", "all-browsers"]);

  it("runs its E2E, packaged app and unit tests with coverage, and nothing else", () => {
    const needed = Object.keys(EXPECTED).filter((name) => EXPECTED[name]?.(macos));
    expect(needed).toEqual(["changes", "unit", "coverage", "e2e", "package"]);
    expect(wrong(asDecided(macos), macos)).toEqual([]);
  });

  it("runs the unit tests and their coverage on macOS", () => {
    for (const name of ["unit", "coverage"]) {
      expect(jobs.get(name)).toContain(
        `\n        os: \${{ fromJSON(needs.changes.outputs.macos-only == 'true' && '["macos-latest"]' || `,
      );
    }
  });

  it("opens every template's site there, as a full run does", () => {
    expect(jobs.get("e2e-linux")).toContain(
      `\n      WEBFORGE_EXPORT_TEMPLATES: \${{ needs.changes.outputs.all-browsers == 'true' && '1' || '0' }}\n`,
    );
  });

  it("never gives a full pass: no Windows timings, nor Windows' packaged app", () => {
    expect(EXPECTED.perf?.(macos)).toBe(false);
  });
});

describe("the chosen test files (#3037)", () => {
  const job = jobs.get("e2e-chosen") ?? "";

  it("run alone when named from Run workflow", () => {
    const run = decided(["e2e-chosen"]);
    const needed = Object.keys(EXPECTED).filter((name) => EXPECTED[name]?.(run));
    expect(needed).toEqual(["changes", "e2e-chosen"]);
    expect(wrong(asDecided(run), run)).toEqual([]);
  });

  it("fail a pull request's CI when they fail", () => {
    const run = decided(["run", "check", "unit", "e2e", "e2e-chosen"]);
    expect(wrong({ ...asDecided(run), "e2e-chosen": "failure" }, run)).toEqual([
      "e2e-chosen: failure, and this run needs it",
    ]);
  });

  it("run on each system whatever another finds, with the other E2E jobs' steps", () => {
    expect(job).toContain("\n      fail-fast: false\n");
    expect(job).toContain("\n    steps: *e2e-steps\n");
  });

  it("leave the other E2E jobs' test steps to those jobs, and theirs to this one", () => {
    const steps = jobs.get("e2e-linux");
    expect(stepOf(steps, "Run the chosen tests")).toContain(
      "\n        if: matrix.part == 'chosen'\n",
    );
    for (const name of [
      "Choose the test projects",
      "Electron E2E tests (Linux, virtual display)",
      "Electron E2E tests",
    ]) {
      expect(stepOf(steps, name)).toMatch(/\n {8}if: .*matrix\.part != 'chosen'\n/);
    }
  });

  it("save no browsers of their own, which only their pull request could use", () => {
    expect(stepOf(jobs.get("e2e-linux"), "Save Playwright browsers")).toContain(
      " && matrix.part != 'chosen'\n",
    );
  });

  it("reach a script only as an environment variable's value: anyone can name a file", () => {
    const uses = ci
      .split("\n")
      .filter((line) => /inputs\.specs|needs\.changes\.outputs\.chosen\b(?!-)/.test(line));
    expect(uses.map((line) => line.trim())).toEqual([
      `SPECS: \${{ inputs.specs }}`,
      `CHOSEN: \${{ needs.changes.outputs.chosen }}`,
    ]);
  });

  it("are offered as many times and speeds by hand as the script takes", () => {
    const inputs = ci.slice(ci.indexOf("\n    inputs:\n"), ci.indexOf("\npermissions:\n"));
    const options = (name: string) =>
      new RegExp(`\\n {6}${name}:\\n(?: {8}.+\\n)*? {8}options: \\[(.+)\\]\\n`)
        .exec(inputs)?.[1]
        ?.replaceAll('"', "")
        .split(", ");
    expect(options("repeat")).toEqual(REPEATS.map(String));
    expect(options("slowed")).toEqual(SPEEDS.map(String));
    expect(options("os")).toEqual([...SYSTEMS]);
  });
});

describe("the exported site's browsers on Linux (#3084)", () => {
  it("fails a run whose export failed, which leaves the browsers' jobs skipped", () => {
    const run = decided(["run", "check", "unit", "e2e", "all-browsers"]);
    const results = {
      ...asDecided(run),
      "e2e-linux-export": "failure",
      "export-browsers": "skipped",
    };
    expect(wrong(results, run)).toEqual([
      "e2e-linux-export: failure, and this run needs it",
      "export-browsers: skipped, and this run needs it",
    ]);
  });

  it("are each opened by one of the two jobs", () => {
    const projects = [
      ...(jobs.get("export-browsers") ?? "").matchAll(/--project=export-(\w+)/g),
    ].map((found) => found[1]);
    expect(projects.toSorted()).toEqual(["chromium", "firefox", "webkit"]);
  });
});

describe("a redraw of the screenshots, from Run workflow (#2951)", () => {
  // Its group and its last job's name are in the quick run's tests above.
  const visual = jobs.get("visual") ?? "";
  /** The step of the Storybook job called `name`. */
  const step = (name: string) => stepOf(visual, name);

  it("runs the Storybook shards, and nothing else but what decides and what sums up", () => {
    const run = decided(["storybook"]);
    const needed = Object.keys(EXPECTED).filter((name) => EXPECTED[name]?.(run));
    expect(needed).toEqual(["changes", "visual"]);
    expect(wrong(asDecided(run), run)).toEqual([]);
  });

  it("rewrites changed screenshots, where any other run only writes missing ones", () => {
    expect(step("Axe and screenshots")).toContain(
      ` --update-snapshots=\${{ inputs.only == 'screenshots' && 'changed' || 'missing' }} `,
    );
  });

  it("leaves any other run its check of what's committed and its artifact", () => {
    const other = "inputs.only != 'screenshots'\n";
    expect(step("Require committed screenshots")).toContain(`\n        if: ${other}`);
    expect(step("Upload screenshots")).toContain(`\n        if: always() && ${other}`);
  });

  it("hands back what changed, only from a shard that passed", () => {
    // No always() or failure(): a shard that failed gathers and uploads nothing.
    for (const name of ["Gather the redrawn screenshots", "Upload the redrawn screenshots"]) {
      expect(step(name)).toContain("\n        if: inputs.only == 'screenshots'\n");
    }
    const upload = step("Upload the redrawn screenshots");
    expect(upload).toContain(`\n          name: ${ARTIFACT}-\${{ matrix.shard }}\n`);
    expect(upload).toContain("\n          if-no-files-found: error\n");
  });

  it("changes nothing on GitHub: the workflow and the job only read", () => {
    expect(ci).toContain("\npermissions:\n  contents: read\n\n");
    expect(visual).not.toContain("permissions:");
  });
});

describe("release.yml", () => {
  it("asks for the full pass before it makes or builds a release", () => {
    const prepare = ciJobs(read(".github/workflows/release.yml")).get("prepare") ?? "";
    const asks = prepare.indexOf('node tools/src/full-pass.ts "$(git rev-parse HEAD)" "$TAG"');
    expect(asks).toBeGreaterThan(-1);
    expect(asks).toBeLessThan(prepare.indexOf("Find or make the draft release"));
  });
});
