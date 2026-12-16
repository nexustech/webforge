import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { benchResultSchema } from "@webforge/tools/lib/bench-result";
import { beforeEach, describe, expect, it } from "vitest";
import {
  compareFromArgs,
  compareRuns,
  DEFAULT_THRESHOLD,
  formatComparison,
  parseThresholds,
  ranBundled,
  readRun,
  slower,
} from "./compare-bench.js";

const run = (medians: Record<string, number>) => new Map(Object.entries(medians));
const defaults = () => DEFAULT_THRESHOLD;

describe("slower", () => {
  it("counts more than 20% slower, and by at least the noise floor", () => {
    expect(slower(12.1, 10, DEFAULT_THRESHOLD)).toBe(true);
    expect(slower(12, 10, DEFAULT_THRESHOLD)).toBe(false);
    // Twice as slow, but by a twentieth of a millisecond: noise.
    expect(slower(0.1, 0.05, DEFAULT_THRESHOLD)).toBe(false);
  });
});

describe("compareRuns (ADR 0022)", () => {
  it("fails a benchmark slower in every round and at its best", () => {
    const [jump] = compareRuns(
      [run({ jump: 3.3 }), run({ jump: 3.4 })],
      [run({ jump: 6.6 }), run({ jump: 6.5 })],
      defaults,
    );
    expect(jump).toEqual({
      name: "jump",
      rounds: [
        { base: 3.3, head: 6.6 },
        { base: 3.4, head: 6.5 },
      ],
      best: { base: 3.3, head: 6.5 },
      regressed: true,
    });
  });

  it("passes one lucky-fast base run, or one slow head run, that the other round doesn't repeat", () => {
    // The first base run was lucky: the head is as fast as the second.
    const [lucky] = compareRuns(
      [run({ export: 500 }), run({ export: 680 })],
      [run({ export: 690 }), run({ export: 675 })],
      defaults,
    );
    expect(lucky?.regressed).toBe(false);
    // The head's first run drifted: its second is as fast as the base.
    const [drift] = compareRuns(
      [run({ export: 670 }), run({ export: 680 })],
      [run({ export: 900 }), run({ export: 690 })],
      defaults,
    );
    expect(drift?.regressed).toBe(false);
  });

  it("uses a benchmark's own threshold, and leaves out one only one side has", () => {
    const thresholds = parseThresholds(
      JSON.stringify({ commit: { regression: 0.5, noiseMs: 1, reason: "spread up to ×1.4" } }),
    );
    const comparisons = compareRuns(
      [run({ commit: 10, old: 1 })],
      [run({ commit: 14, added: 1 })],
      thresholds,
    );
    expect(comparisons.map((each) => [each.name, each.regressed])).toEqual([["commit", false]]);
    expect(() => compareRuns([run({})], [], defaults)).toThrow("same number of runs");
    expect(() =>
      parseThresholds(JSON.stringify({ commit: { regression: 0.5, noiseMs: 1 } })),
    ).toThrow();
  });

  it("writes each round's ratio for the log", () => {
    const text = formatComparison(
      compareRuns(
        [run({ keystroke: 0.06 }), run({ keystroke: 0.05 })],
        [run({ keystroke: 0.06 }), run({ keystroke: 0.06 })],
        defaults,
      ),
    );
    expect(text).toBe(
      "ok        keystroke                best 0.060 ms against 0.050 ms, rounds ×1.00 ×1.20",
    );
  });
});

describe("compareFromArgs: the command line CI runs", () => {
  const tempDir = tempDirFactory("webforge-bench-compare-");
  let dir: string;
  beforeEach(() => {
    dir = tempDir();
  });

  /**
   * A results folder `name` with `medians`, as `pnpm bench` writes them: with the marker of a
   * bundled run (#2226) unless `bundled` is false, as a run from before the bundling has none.
   */
  const results = (name: string, medians: Record<string, number>, bundled = true) => {
    const folder = join(dir, name);
    mkdirSync(folder);
    for (const [bench, p50] of Object.entries(medians)) {
      const result = { latency: { p50, mean: p50 }, ...(bundled ? { bundled: true } : {}) };
      writeFileSync(join(folder, `${bench}.json`), JSON.stringify(result));
    }
    return folder;
  };

  it("compares the folders after --base and --head, with the thresholds file's room", () => {
    const base = [results("base-1", { commit: 10 }), results("base-2", { commit: 10 })];
    const head = [results("head-1", { commit: 14 }), results("head-2", { commit: 14 })];
    const args = ["--base", ...base, "--head", ...head];

    const failed = compareFromArgs(args);
    expect(failed.ok).toBe(false);
    expect(failed.report).toContain("1 benchmark(s) slower than the base in every round");

    const thresholds = join(dir, "thresholds.json");
    writeFileSync(
      thresholds,
      JSON.stringify({ commit: { regression: 0.5, noiseMs: 1, reason: "spread up to ×1.4" } }),
    );
    expect(compareFromArgs(["--thresholds", thresholds, ...args])).toEqual({
      ok: true,
      report: "ok        commit                   best 14.0 ms against 10.0 ms, rounds ×1.40 ×1.40",
    });
    // A thresholds file that isn't there leaves the default.
    expect(compareFromArgs(["--thresholds", join(dir, "none.json"), ...args]).ok).toBe(false);
  });

  it("gates two runs from before the bundling as it did", () => {
    const base = [
      results("base-1", { commit: 10 }, false),
      results("base-2", { commit: 10 }, false),
    ];
    const head = [
      results("head-1", { commit: 14 }, false),
      results("head-2", { commit: 14 }, false),
    ];
    expect(compareFromArgs(["--base", ...base, "--head", ...head]).ok).toBe(false);
  });

  // Each round's [base, head], bundled or not (#2226).
  const mixed = (first: [boolean, boolean], second: [boolean, boolean]) =>
    compareFromArgs([
      "--base",
      results("base-1", { commit: 21 }, first[0]),
      results("base-2", { commit: 21 }, second[0]),
      "--head",
      results("head-1", { commit: 10 }, first[1]),
      results("head-2", { commit: 10 }, second[1]),
    ]);

  it("times a base through the runner against a bundled head, the change that bundles them, with a warning", () => {
    const warning =
      "Not gated: the base's benchmarks ran through vitest's module runner and the head's " +
      "bundled, the change that bundles them (#2226, ADR 0022 decision 5).";
    expect(mixed([false, true], [false, true])).toEqual({
      ok: true,
      report: `${warning}\n\ntimed     commit                   best 10.0 ms against 21.0 ms, rounds ×0.48 ×0.48`,
      warning,
    });
  });

  it.each<[string, [boolean, boolean], [boolean, boolean], string]>([
    [
      "a bundled base, a head through the runner",
      [true, false],
      [true, false],
      "bundled, the head's through vitest's module runner",
    ],
    [
      "rounds that differ within one side",
      [true, true],
      [false, true],
      "partly bundled, the head's bundled",
    ],
  ])("fails %s, saying why", (_, first, second, how) => {
    const outcome = mixed(first, second);
    expect(outcome.ok).toBe(false);
    expect(outcome.report).toContain(`Not comparable: the base's benchmarks ran ${how}.`);
    expect(outcome.warning).toBeUndefined();
  });
});

describe("benchResultSchema", () => {
  it("keeps vitest's other figures, latency's too, for measure.ts to write back (#2539)", () => {
    const result = {
      latency: { p50: 1, mean: 1.1, p99: 3, min: 0.9, samplesCount: 40 },
      throughput: { mean: 900 },
      period: 1,
    };
    expect(benchResultSchema.parse(result)).toEqual(result);
  });
});

describe("readRun", () => {
  const tempDir = tempDirFactory("webforge-bench-results-");
  let dir: string;
  beforeEach(() => {
    dir = tempDir();
  });

  it("reads each result's median, by its file's name", () => {
    mkdirSync(join(dir, "nested"));
    writeFileSync(
      join(dir, "history-jump.json"),
      JSON.stringify({ latency: { p50: 3.3, mean: 3.4 } }),
    );
    writeFileSync(join(dir, "export-full.json"), JSON.stringify({ latency: { mean: 670 } }));
    writeFileSync(join(dir, "notes.txt"), "not a result");
    expect(readRun(dir)).toEqual(
      new Map([
        ["export-full", 670],
        ["history-jump", 3.3],
      ]),
    );
  });

  it("says a run ran bundled only if every result does (#2226)", () => {
    const result = (bundled: boolean) =>
      JSON.stringify({ latency: { mean: 1 }, ...(bundled ? { bundled: true } : {}) });
    writeFileSync(join(dir, "a.json"), result(true));
    expect(ranBundled(dir)).toBe(true);
    // A result left by an older run in the same folder.
    writeFileSync(join(dir, "b.json"), result(false));
    expect(ranBundled(dir)).toBe(false);
  });

  it("says a folder with no results didn't run bundled", () => {
    expect(ranBundled(dir)).toBe(false);
  });
});
