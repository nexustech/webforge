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

/** A run whose benchmarks took `figures`: one number for all of its samples, or [fastest, median]. */
const run = (figures: Record<string, number | readonly [fastest: number, median: number]>) =>
  new Map(
    Object.entries(figures).map(([name, figure]) => {
      const [fastest, median] = typeof figure === "number" ? [figure, figure] : figure;
      return [name, { fastest, median }];
    }),
  );
const defaults = () => DEFAULT_THRESHOLD;

describe("slower", () => {
  it("counts more than 20% slower, and by at least the noise floor", () => {
    expect(slower(12.1, 10, DEFAULT_THRESHOLD)).toBe(true);
    expect(slower(12, 10, DEFAULT_THRESHOLD)).toBe(false);
    // Twice as slow, but by a fortieth of a millisecond: noise.
    expect(slower(0.05, 0.025, DEFAULT_THRESHOLD)).toBe(false);
    // A rule at 0.2 ms made half as slow again counts (#2798).
    expect(slower(0.3, 0.2, DEFAULT_THRESHOLD)).toBe(true);
  });
});

describe("compareRuns (ADR 0022)", () => {
  it("fails a benchmark slower in every round and at its best", () => {
    const [jump] = compareRuns(
      [run({ jump: 3.3 }), run({ jump: 3.4 })],
      [run({ jump: 6.6 }), run({ jump: 6.5 })],
      defaults,
    );
    const figure = {
      rounds: [
        { base: 3.3, head: 6.6 },
        { base: 3.4, head: 6.5 },
      ],
      best: { base: 3.3, head: 6.5 },
      slower: true,
    };
    expect(jump).toEqual({ name: "jump", fastest: figure, median: figure });
  });

  it("passes one lucky-fast base run, or one slow head run, that the other round doesn't repeat", () => {
    // The first base run was lucky: the head is as fast as the second.
    const [lucky] = compareRuns(
      [run({ export: 500 }), run({ export: 680 })],
      [run({ export: 690 }), run({ export: 675 })],
      defaults,
    );
    expect(lucky?.fastest.slower).toBe(false);
    // The head's first run drifted: its second is as fast as the base.
    const [drift] = compareRuns(
      [run({ export: 670 }), run({ export: 680 })],
      [run({ export: 900 }), run({ export: 690 })],
      defaults,
    );
    expect(drift?.fastest.slower).toBe(false);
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
    expect(comparisons.map((each) => [each.name, each.fastest.slower])).toEqual([
      ["commit", false],
    ]);
    expect(() => compareRuns([run({})], [], defaults)).toThrow("same number of runs");
    expect(() =>
      parseThresholds(JSON.stringify({ commit: { regression: 0.5, noiseMs: 1 } })),
    ).toThrow();
  });

  it("writes each round's ratio for the log", () => {
    const text = formatComparison(
      compareRuns(
        [run({ keystroke: [0.06, 0.08] }), run({ keystroke: [0.05, 0.08] })],
        [run({ keystroke: [0.06, 0.1] }), run({ keystroke: [0.06, 0.08] })],
        defaults,
      ),
    );
    expect(text).toBe(
      "ok        keystroke                fastest 0.060 ms against 0.050 ms, rounds ×1.00 ×1.20; median 0.080 ms against 0.080 ms, rounds ×1.25 ×1.00",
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
   * A results folder `name` with `figures` (as `run`'s), as `pnpm bench` writes them: with the marker of a
   * bundled run (#2226) unless `bundled` is false, as a run from before the bundling has none.
   */
  const results = (
    name: string,
    figures: Record<string, number | readonly [fastest: number, median: number]>,
    bundled = true,
  ) => {
    const folder = join(dir, name);
    mkdirSync(folder);
    for (const [bench, { fastest, median }] of run(figures)) {
      const latency = { min: fastest, p50: median, mean: median };
      const result = { latency, ...(bundled ? { bundled: true } : {}) };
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
      report:
        "ok        commit                   fastest 14.0 ms against 10.0 ms, rounds ×1.40 ×1.40; median 14.0 ms against 10.0 ms, rounds ×1.40 ×1.40",
    });
    // A thresholds file that isn't there leaves the default.
    expect(compareFromArgs(["--thresholds", join(dir, "none.json"), ...args]).ok).toBe(false);
  });

  it("warns of a benchmark whose median alone is slower in every round, and passes it", () => {
    // Work that only some commits do: the fastest never has it.
    const base = [1, 2, 3].map((round) => results(`base-${round}`, { commit: [10, 12] }));
    const head = [1, 2, 3].map((round) => results(`head-${round}`, { commit: [10, 20] }));
    const outcome = compareFromArgs(["--base", ...base, "--head", ...head]);
    const warning =
      "1 benchmark(s) slower than the base in every round by the median, though not by the " +
      "fastest sample, so not failed (ADR 0022): commit";
    expect(outcome).toMatchObject({ ok: true, warning });
    expect(outcome.report).toContain(warning);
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
      report: `${warning}\n\ntimed     commit                   fastest 10.0 ms against 21.0 ms, rounds ×0.48 ×0.48; median 10.0 ms against 21.0 ms, rounds ×0.48 ×0.48`,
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

// Each benchmark's [fastest, median] in milliseconds, from the logs of CI's Benchmarks job.
describe("compareRuns on CI's recorded runs (#2798)", () => {
  type Rounds = readonly (readonly [fastest: number, median: number])[];
  const compareOne = (base: Rounds, head: Rounds) => {
    const [only] = compareRuns(
      base.map((each) => run({ rule: each })),
      head.map((each) => run({ rule: each })),
      defaults,
    );
    if (only === undefined) throw new Error("Nothing was compared");
    return only;
  };

  // What the gate failed while it judged by the median, on pull requests whose code didn't reach
  // the rule: `median.slower` is that verdict.
  it.each<[string, Rounds, Rounds]>([
    [
      "unusedCssRules (run 51541807764)",
      [
        [0.3572, 0.38],
        [0.3571, 0.38],
      ],
      [
        [0.3581, 0.66],
        [0.3691, 0.63],
      ],
    ],
    [
      "buyButtonLinks (run 51829866226)",
      [
        [0.4102, 0.42],
        [0.4062, 0.41],
      ],
      [
        [0.4077, 0.59],
        [0.9129, 0.96],
      ],
    ],
    [
      "externalResources (run 51829866226)",
      [
        [0.4604, 0.47],
        [0.4456, 0.45],
      ],
      [
        [0.8916, 0.96],
        [0.4943, 0.96],
      ],
    ],
    [
      "missingImages (run 51892389609)",
      [
        [0.4482, 0.75],
        [0.4494, 0.63],
      ],
      [
        [0.4403, 1.15],
        [0.4413, 0.83],
      ],
    ],
    [
      "notes (run 51892389609)",
      [
        [0.3442, 0.39],
        [0.3439, 0.37],
      ],
      [
        [0.3395, 0.74],
        [0.3476, 0.52],
      ],
    ],
  ])("passes %s, which failed by its median", (_, base, head) => {
    const { fastest, median } = compareOne(base, head);
    expect(median.slower).toBe(true);
    expect(fastest.slower).toBe(false);
  });

  // Run 51419292713: the head was slow in both rounds from its first sample to its last, though
  // the rule's code was the same. Only another round tells that from a slower rule.
  const outdatedYear: { readonly base: Rounds; readonly head: Rounds } = {
    base: [
      [0.6375, 0.65],
      [0.6576, 0.67],
    ],
    head: [
      [0.7886, 0.82],
      [0.7896, 0.81],
    ],
  };

  it("fails outdatedYear on its two recorded rounds, and passes it with a third", () => {
    const { base, head } = outdatedYear;
    expect(compareOne(base, head).fastest.slower).toBe(true);
    // That run had no third round: this is the first of the pull request's next run (51428581012),
    // the same rule's code on a slower machine.
    expect(compareOne([...base, [1.4042, 1.45]], [...head, [1.236, 1.25]]).fastest.slower).toBe(
      false,
    );
  });

  // PR 2930 made Site Check faster (run 51924495200). With its sides swapped, that's a slowdown of
  // about ×1.4, which has to fail.
  it.each<[string, Rounds, Rounds]>([
    [
      "publish with PR 2930 taken back",
      [
        [18.8722, 19.1],
        [19.6838, 20.35],
      ],
      [
        [27.4477, 27.84],
        [28.5171, 29.32],
      ],
    ],
    [
      "outdatedYear with PR 2930 taken back",
      [
        [0.8856, 0.89],
        [1.0995, 1.11],
      ],
      [
        [1.2851, 1.3],
        [1.4811, 1.51],
      ],
    ],
    [
      "missingImages with PR 2930 taken back",
      [
        [0.3284, 0.34],
        [0.3151, 0.32],
      ],
      [
        [0.6108, 0.62],
        [0.6349, 0.64],
      ],
    ],
  ])("fails %s, really slower", (_, base, head) => {
    expect(compareOne(base, head).fastest.slower).toBe(true);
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

  it("reads each result's fastest sample and median, by its file's name", () => {
    mkdirSync(join(dir, "nested"));
    writeFileSync(
      join(dir, "history-jump.json"),
      JSON.stringify({ latency: { min: 3.1, p50: 3.3, mean: 3.4 } }),
    );
    writeFileSync(
      join(dir, "export-full.json"),
      JSON.stringify({ latency: { min: 650, mean: 670 } }),
    );
    writeFileSync(join(dir, "notes.txt"), "not a result");
    expect(readRun(dir)).toEqual(
      new Map([
        ["export-full", { fastest: 650, median: 670 }],
        ["history-jump", { fastest: 3.1, median: 3.3 }],
      ]),
    );
  });

  it("fails a result without its fastest sample, naming the file, rather than read it as zero", () => {
    writeFileSync(join(dir, "commit.json"), JSON.stringify({ latency: { p50: 10, mean: 10 } }));
    expect(() => readRun(dir)).toThrow(/commit\.json isn't a benchmark's result: .*latency\.min/s);
  });

  it("says a run ran bundled only if every result does (#2226)", () => {
    const result = (bundled: boolean) =>
      JSON.stringify({ latency: { min: 1, mean: 1 }, ...(bundled ? { bundled: true } : {}) });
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
