import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  appSpecs,
  FIT_ROUND,
  GROUPS,
  groupsFor,
  oneFitRound,
  problems,
  readDurations,
  run,
  SUITE_MINUTES,
  SYSTEMS,
  systemOf,
} from "./e2e-groups.js";
import { ciJobs } from "./lib/ci-jobs.test-helper.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** `n` specs, `app/s01.spec.ts`…, the k-th taking k seconds. */
function specs(n: number): { names: string[]; seconds: Record<string, number> } {
  const names = Array.from(
    { length: n },
    (_, at) => `app/s${String(at + 1).padStart(2, "0")}.spec.ts`,
  );
  return { names, seconds: Object.fromEntries(names.map((name, at) => [name, at + 1])) };
}

/** The groups' longest less their shortest, as a share of the longest. */
function gap(seconds: readonly number[]): number {
  const longest = Math.max(...seconds);
  return longest === 0 ? 0 : (longest - Math.min(...seconds)) / longest;
}

describe("groupsFor", () => {
  it("puts every spec in exactly one group, whatever the count", () => {
    const { names, seconds } = specs(40);
    for (let count = 1; count <= 6; count++) {
      const groups = groupsFor(names, seconds, count);
      expect(groups).toHaveLength(count);
      expect(groups.flatMap((group) => group.specs).toSorted()).toEqual(names);
      expect(problems(names, groups)).toEqual([]);
    }
  });

  it("balances them by time, longest first, not by count", () => {
    // One long spec and many short ones: by count, the first group would hold the long one too.
    const names = ["app/drag.spec.ts", ...specs(9).names];
    const seconds = { ...specs(9).seconds, "app/drag.spec.ts": 45 };
    const groups = groupsFor(names, seconds, 2);
    expect(groups[0]).toEqual({ specs: ["app/drag.spec.ts"], seconds: 45 });
    expect(groups[1]?.seconds).toBe(45);
  });

  it("counts a spec the file doesn't have as the median, and leaves out one that's gone", () => {
    const groups = groupsFor(
      ["app/a.spec.ts", "app/b.spec.ts", "app/c.spec.ts", "app/new.spec.ts"],
      { "app/a.spec.ts": 10, "app/b.spec.ts": 20, "app/c.spec.ts": 30, "app/gone.spec.ts": 99 },
      1,
    );
    expect(groups).toEqual([
      {
        specs: ["app/a.spec.ts", "app/b.spec.ts", "app/c.spec.ts", "app/new.spec.ts"],
        seconds: 80,
      },
    ]);
  });

  it("gives the same groups for the same specs and times, in any order", () => {
    const { names, seconds } = specs(30);
    // Ties everywhere: equal times are ordered by name.
    const tied = Object.fromEntries(names.map((name) => [name, 5]));
    for (const times of [seconds, tied]) {
      const once = groupsFor(names, times, 3);
      expect(groupsFor(names.toReversed(), times, 3)).toEqual(once);
      expect(groupsFor(names, times, 3)).toEqual(once);
    }
  });

  it("gives empty groups when there are more groups than specs, which problems refuses", () => {
    const groups = groupsFor(["app/a.spec.ts"], {}, 2);
    expect(problems(["app/a.spec.ts"], groups)).toEqual([
      "Group 2 has no specs: pnpm e2e would run every one.",
    ]);
  });
});

describe("problems", () => {
  const two = ["app/a.spec.ts", "app/b.spec.ts"];

  it("finds a spec left out, one given twice, and one that isn't on disk", () => {
    expect(
      problems(two, [
        { specs: ["app/a.spec.ts", "app/c.spec.ts"], seconds: 1 },
        { specs: ["app/a.spec.ts"], seconds: 1 },
      ]),
    ).toEqual([
      "app/a.spec.ts is in 2 groups, not one.",
      "app/b.spec.ts is in 0 groups, not one.",
      "app/c.spec.ts is in a group but not on disk.",
    ]);
  });

  it("finds a spec whose name Playwright would also match to another's file", () => {
    const nested = ["app/a.spec.ts", "app/old/app/a.spec.ts"];
    expect(problems(nested, [{ specs: nested, seconds: 1 }])).toEqual([
      "app/a.spec.ts, as Playwright reads it, also matches app/old/app/a.spec.ts.",
    ]);
  });
});

describe("the specs on disk and the durations file", () => {
  const specsOnDisk = appSpecs(join(ROOT, "e2e"));
  const durations = readDurations(ROOT);

  it("finds the app's specs, as Playwright names them", () => {
    expect(specsOnDisk.length).toBeGreaterThan(100);
    expect(specsOnDisk).toContain("app/add.spec.ts");
    expect(specsOnDisk.every((spec) => /^app\/[\w./-]+\.spec\.ts$/.test(spec))).toBe(true);
  });

  it.each(SYSTEMS)("splits %s's specs into groups within 10%% of each other", (system) => {
    const groups = groupsFor(specsOnDisk, durations.seconds[system], GROUPS[system]);
    expect(problems(specsOnDisk, groups)).toEqual([]);
    expect(gap(groups.map((group) => group.seconds))).toBeLessThan(0.1);
  });

  it("leaves out dialog-fit's rounds but one, and balances what's left (#3030)", () => {
    const left = oneFitRound(specsOnDisk);
    const out = specsOnDisk.filter((spec) => !left.includes(spec));
    // The rounds alone: its other specs, beside its folder, always run.
    expect(out.length).toBeGreaterThan(5);
    expect(out.every((spec) => spec.startsWith("app/dialog-fit/"))).toBe(true);
    expect(left).toEqual(
      expect.arrayContaining([FIT_ROUND, "app/dialog-fit-checks.spec.ts", "app/add.spec.ts"]),
    );
    const groups = groupsFor(left, durations.seconds.windows, GROUPS.windows);
    expect(problems(left, groups)).toEqual([]);
    expect(gap(groups.map((group) => group.seconds))).toBeLessThan(0.1);
    expect(() => oneFitRound(out)).toThrow("960-dark.spec.ts isn't on disk");
  });

  it("leaves in the round with the keyboard's rules, 7 and 8", () => {
    const rounds = readFileSync(join(ROOT, "e2e/app/dialog-fit/rounds.ts"), "utf8");
    const own = rounds.split(`slug: "${basename(FIT_ROUND, ".spec.ts")}"`)[1];
    const rules = /\brules: \[([\d, ]+)\]/.exec(own ?? "")?.[1]?.split(", ");
    expect(rules).toEqual(expect.arrayContaining(["7", "8"]));
  });
});

describe("the command line", () => {
  const root = ROOT;

  it("prints one group's specs, for the system as RUNNER_OS names it", () => {
    const result = run(["Linux", "2/3"], root);
    expect(
      "out" in result && result.out.split(" ").every((spec) => spec.endsWith(".spec.ts")),
    ).toBe(true);
  });

  it.each(SYSTEMS)("runs every spec once across %s's GROUPS parts", (system) => {
    const all = Array.from({ length: GROUPS[system] }, (_, at) => at + 1).flatMap((group) => {
      const each = run([system, `${group}/${GROUPS[system]}`], root);
      return "out" in each ? each.out.split(" ") : [];
    });
    expect(all.toSorted()).toEqual(appSpecs(join(root, "e2e")));
  });

  it("says how to call it, and refuses a group that isn't there", () => {
    expect(run(["beos", "1/3"], root)).toHaveProperty("error");
    expect(run(["linux"], root)).toHaveProperty("error");
    expect(run(["linux", "4/3"], root)).toEqual({ error: "There's no group 4/3." });
    expect(run(["linux", "0/3"], root)).toEqual({ error: "There's no group 0/3." });
    expect(run(["windows", "1/4", "--one-round"], root)).toHaveProperty("error");
  });

  it("splits all but dialog-fit's other rounds with --one-fit-round", () => {
    const all = [1, 2, 3, 4].flatMap((group) => {
      const each = run(["Windows", `${group}/4`, "--one-fit-round"], root);
      return "out" in each ? each.out.split(" ") : [];
    });
    expect(all.toSorted()).toEqual(oneFitRound(appSpecs(join(root, "e2e"))));
  });

  it("sums up each system's groups", () => {
    const result = run(["macos", "--summary"], root);
    expect("out" in result && result.out.match(/^app-\d+: /gm)).toHaveLength(GROUPS.macos);
  });

  it("reads RUNNER_OS's names", () => {
    expect(systemOf("Linux")).toBe("linux");
    expect(systemOf("Windows")).toBe("windows");
    expect(systemOf("macOS")).toBe("macos");
    expect(systemOf("BeOS")).toBeUndefined();
  });
});

describe("Playwright's app project", () => {
  it("stops a run on CI after SUITE_MINUTES, macOS's own and the others'", () => {
    const config = readFileSync(join(ROOT, "e2e/playwright.config.ts"), "utf8");
    expect(SUITE_MINUTES.linux).toBe(SUITE_MINUTES.windows);
    expect(config).toContain(
      `globalTimeout: process.env.CI ? (process.env.RUNNER_OS === "macOS" ? ${SUITE_MINUTES.macos} : ${SUITE_MINUTES.linux}) * 60_000 : 0,`,
    );
  });

  it("gives a test as many times longer when the app is slowed (#3037)", () => {
    const config = readFileSync(join(ROOT, "e2e/playwright.config.ts"), "utf8");
    expect(config).toContain("\n  timeout: 60_000 * Math.max(1, cpuSlowdown()),\n");
  });

  it("takes the spec files the groups take, and nothing else", () => {
    const config = readFileSync(join(ROOT, "e2e/playwright.config.ts"), "utf8");
    expect(config).toContain('{ name: "app", testDir: "./app", testMatch: /\\.spec\\.ts$/ }');
  });
});

describe("ci.yml", () => {
  const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");

  it("runs each system's app tests in GROUPS parts, named app-1 to app-n", () => {
    expect(ci).toContain(
      `part: [app-1, app-2, app-3, app-4]\n        app-groups: [${GROUPS.linux}]`,
    );
    // Windows' and macOS's legs come from the `changes` job's `legs` (#2215).
    expect(ci).toContain(`local win_groups=${GROUPS.windows} mac_groups=${GROUPS.macos} `);
  });

  it.each(["e2e-linux", "e2e-linux-export", "export-browsers"])(
    "gives Linux's %s job Playwright's limit and 9 minutes for the rest",
    (name) => {
      expect(ciJobs(ci).get(name)).toContain(`\n    timeout-minutes: ${SUITE_MINUTES.linux + 9}\n`);
    },
  );

  it("gives Windows' and macOS's E2E jobs Playwright's limit and time for the rest", () => {
    expect(ci).toContain(
      `timeout-minutes: \${{ matrix.os == 'macos-latest' && ${SUITE_MINUTES.macos + 10} || ${SUITE_MINUTES.windows + 9} }}`,
    );
  });

  it("takes each part's specs from e2e-groups.ts, not Playwright's --shard", () => {
    expect(ci).toContain(`node tools/src/e2e-groups.ts "$RUNNER_OS" "\${PART#app-}/$APP_GROUPS"`);
    expect(ci).not.toMatch(/--project=app --shard/);
  });
});
