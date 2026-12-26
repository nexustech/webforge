import { type Durations, GROUPS, SYSTEMS } from "@webforge/tools/e2e-groups";
import type { Job } from "@webforge/tools/lib/ci-runs";
import type { GhAsync } from "@webforge/tools/lib/gh";
import { describe, expect, it } from "vitest";
import {
  appPart,
  headroom,
  main,
  medians,
  type PartTime,
  passedParts,
  specSeconds,
} from "./e2e-durations.js";

/** A line as `gh run view --job … --log` gives it, from 4 Dec's nightly run. */
const line = (job: string, text: string) =>
  `${job}\tUNKNOWN STEP\t2026-12-04T02:45:19.3595864Z ${text}`;

const WINDOWS = "E2E (windows-latest, app-1)";
const LINUX = "E2E (ubuntu-latest, app-1)";

describe("specSeconds", () => {
  it("sums each spec's tests on Windows, its paths with backslashes and its passes as ok", () => {
    const log = [
      line(WINDOWS, "Running 166 tests using 1 worker"),
      line(
        WINDOWS,
        "  ok   1 [app] › app\\accessibility.spec.ts:29:1 › the start screen, the editor and its main dialogs pass axe (7.9s)",
      ),
      line(
        WINDOWS,
        "  ok   2 [app] › app\\accessibility.spec.ts:67:1 › the core flows work from the keyboard alone (2.9s)",
      ),
      line(
        WINDOWS,
        "  -   76 [app] › app\\canvas-cover.spec.ts:82:1 › never shows a site's page unstyled, as it's created or opened again",
      ),
      line(
        WINDOWS,
        "  ok  77 [app] › app\\canvas-history.spec.ts:84:3 › Puck canvas with Webforge history › hides Puck's own Undo and Redo buttons (1.9s)",
      ),
      line(WINDOWS, "  1 skipped"),
      line(WINDOWS, "  3 passed (14.8m)"),
    ].join("\r\n");
    expect([...(specSeconds(log, WINDOWS) ?? [])]).toEqual([
      ["app/accessibility.spec.ts", expect.closeTo(10.8)],
      // Its one test skipped here: measured as 0.
      ["app/canvas-cover.spec.ts", 0],
      ["app/canvas-history.spec.ts", 1.9],
    ]);
  });

  it("reads Linux's ✓, and times in ms and minutes", () => {
    const log = [
      line(
        LINUX,
        "  ✓    1 [app] › app/add.spec.ts:28:1 › adds sections and elements by click (2.1s)",
      ),
      line(LINUX, "  ✓    2 [app] › app/add.spec.ts:49:1 › adds a Booking button (2.11) (500ms)"),
      line(LINUX, "  ✓    3 [app] › app/drag.spec.ts:10:1 › drags a long way (1.5m)"),
      line(LINUX, "  3 passed (1.6m)"),
    ].join("\n");
    expect(Object.fromEntries(specSeconds(log, LINUX) ?? [])).toEqual({
      "app/add.spec.ts": 2.6,
      "app/drag.spec.ts": 90,
    });
  });

  it("stops on a result line it can't read, naming the job and the line", () => {
    const unknownMark = [
      line(LINUX, "  ?    1 [app] › app/add.spec.ts:28:1 › adds sections (2.1s)"),
      line(LINUX, "  1 passed (2.1s)"),
    ].join("\n");
    expect(() => specSeconds(unknownMark, LINUX)).toThrow(
      `Can't read this result line in ${LINUX}'s log: ?    1 [app] › app/add.spec.ts:28:1 › adds sections (2.1s)`,
    );
    const noTime = [
      line(LINUX, "  ✓    1 [app] › app/add.spec.ts:28:1 › adds sections"),
      line(LINUX, "  1 passed (2.1s)"),
    ].join("\n");
    expect(() => specSeconds(noTime, LINUX)).toThrow("Can't read this result line");
  });

  it("stops when the results don't add up to Playwright's summary, or there's none", () => {
    const one = line(LINUX, "  ✓    1 [app] › app/add.spec.ts:28:1 › adds sections (2.1s)");
    expect(() => specSeconds([one, line(LINUX, "  2 passed (4.0s)")].join("\n"), LINUX)).toThrow(
      `${LINUX}'s log reads 1 test results, but Playwright counted 2`,
    );
    expect(() => specSeconds(one, LINUX)).toThrow(`${LINUX}'s log has no "N passed" line`);
  });

  it("gives nothing for a part that ran no tests, as a trial branch's once did", () => {
    const log = [
      line(WINDOWS, "$ playwright test --project=app --shard=3/3"),
      line(WINDOWS, "Post job cleanup."),
    ].join("\n");
    expect(specSeconds(log, WINDOWS)).toBeUndefined();
  });

  it("counts another project's results toward the summary but not the app's specs", () => {
    const log = [
      line(LINUX, "  ✓    1 [app] › app/add.spec.ts:28:1 › adds sections (2.1s)"),
      line(LINUX, "  ✓    2 [export-setup] › export/site.setup.ts:5:1 › exports the site (9.0s)"),
      line(LINUX, "  2 passed (11.1s)"),
    ].join("\n");
    expect(Object.fromEntries(specSeconds(log, LINUX) ?? [])).toEqual({ "app/add.spec.ts": 2.1 });
  });
});

describe("the app parts of a run", () => {
  const job = (id: number, name: string, conclusion: string | null = "success"): Job => ({
    id,
    name,
    conclusion,
  });

  it("reads a part's system and number from its job's name", () => {
    expect(appPart("E2E (ubuntu-latest, app-2)")).toEqual({ system: "linux", part: 2 });
    expect(appPart("E2E (macos-latest, app-4)")).toEqual({ system: "macos", part: 4 });
    expect(appPart("E2E (windows-latest, export)")).toBeUndefined();
    expect(appPart("Unit tests (ubuntu-latest, 1/3)")).toBeUndefined();
  });

  it("takes a system's parts only when all of them are there and passed", () => {
    const parts = passedParts([
      job(1, "E2E (ubuntu-latest, app-1)"),
      job(2, "E2E (ubuntu-latest, app-2)"),
      job(3, "E2E (ubuntu-latest, export)", "failure"),
      job(4, "E2E (windows-latest, app-1)"),
      job(5, "E2E (windows-latest, app-2)", "failure"),
      job(6, "E2E (macos-latest, app-2)"),
      job(7, "Changes"),
    ]);
    expect([...parts.keys()]).toEqual(["linux"]);
    expect(parts.get("linux")?.map((each) => each.id)).toEqual([1, 2]);
  });
});

describe("medians", () => {
  it("takes each spec's median over the runs it's in, to a tenth, sorted by spec", () => {
    const runs = [
      new Map([
        ["app/b.spec.ts", 10],
        ["app/a.spec.ts", 1],
      ]),
      new Map([["app/b.spec.ts", 20.04]]),
      new Map([["app/b.spec.ts", 30]]),
    ];
    expect(medians(runs)).toEqual({ "app/a.spec.ts": 1, "app/b.spec.ts": 20 });
    expect(Object.keys(medians(runs))).toEqual(["app/a.spec.ts", "app/b.spec.ts"]);
  });
});

describe("headroom", () => {
  const time = (system: PartTime["system"], part: number, of: number, seconds: number, run = 1) =>
    ({ system, part, of, seconds, run }) satisfies PartTime;
  /** Every part of GROUPS on each system, at `seconds`, in run `run`. */
  const whole = (seconds: number, run = 1) =>
    SYSTEMS.flatMap((system) =>
      Array.from({ length: GROUPS[system] }, (_, at) =>
        time(system, at + 1, GROUPS[system], seconds, run),
      ),
    );

  it("gives each part's slowest run against its system's limit, macOS's longer", () => {
    const { lines, over } = headroom([
      ...whole(600, 1),
      ...whole(500, 2),
      time("macos", 2, 5, 1302, 3),
    ]);
    expect(over).toBe(0);
    expect(lines).toContain("  linux: 2 runs of 4 parts, against 26 minutes:");
    expect(lines).toContain("    app-1: 600 s in run 1, 38.5%");
    expect(lines).toContain("  macos: 3 runs of 5 parts, against 30 minutes:");
    expect(lines).toContain("    app-2: 1302 s in run 3, 72.3%");
  });

  it("warns of each part over 75% of its limit, to a tenth", () => {
    const parts = whole(600).map((each) =>
      each.system === "windows" && each.part === 1 ? { ...each, seconds: 1200 } : each,
    );
    // 1170.7 s is 75.04% of 26 minutes: printed and compared as 75.0%, so not over.
    parts.push(time("linux", 2, GROUPS.linux, 1170.7, 2));
    const { lines, over } = headroom(parts);
    expect(over).toBe(1);
    expect(lines).toContain("    app-1: 1200 s in run 1, 76.9%, over");
    expect(lines).toContain("    app-2: 1171 s in run 2, 75.0%");
    expect(lines.at(-1)).toBe(
      "Warning: 1 part's slowest run took over 75% of the limit: rebalance, add a group or raise the limit (#2224).",
    );
  });

  it("leaves out runs from before GROUPS changed, and says so", () => {
    // #2224's slowest four-part macOS run: 1530 s, under the 26 minutes of its day.
    const { lines, over } = headroom([...whole(600), time("macos", 1, 4, 1530, 48161240016)]);
    expect(over).toBe(0);
    expect(lines).toContain(
      "  macos: 1 run of 5 parts, against 30 minutes; 1 run with other groups left out:",
    );
    expect(lines.some((line) => line.includes("1530"))).toBe(false);
  });

  it("says a system with no run of its parts has unknown headroom", () => {
    const { lines, over, unknown } = headroom(
      [...whole(600).filter((each) => each.system !== "macos"), time("macos", 1, 4, 1530, 7)],
      100,
    );
    expect(over).toBe(0);
    expect(unknown).toBe(1);
    expect(lines).toContain(
      "  macos: no measured run has its 5 parts, so its headroom is unknown; 1 run with other groups left out.",
    );
    expect(lines.at(-1)).toBe(
      "Warning: macos's headroom is unknown: no passing run of its 5 parts in the last 100 runs and the nightly ones before them.",
    );
  });
});

describe("main", () => {
  /**
   * `runs` runs with every system's app parts passed but `failing`'s, each part's log timing one
   * spec.
   */
  function fakeGh(runs: number, seconds: (run: number) => number, failing?: string) {
    const calls: string[] = [];
    const systems = [
      ["ubuntu-latest", GROUPS.linux],
      ["windows-latest", GROUPS.windows],
      ["macos-latest", GROUPS.macos],
    ] as const;
    const gh: GhAsync = async (args) => {
      const joined = args.join(" ");
      calls.push(joined);
      if (joined.startsWith("api rate_limit")) return "5000\n1796261837\n";
      // The runs below hold every system: no other night has more.
      if (joined.includes("--event schedule")) return "[]";
      if (joined.startsWith("run list")) {
        return JSON.stringify([
          // Started by hand, on any branch: never read.
          { databaseId: 99, conclusion: "success", event: "workflow_dispatch" },
          ...Array.from({ length: runs }, (_, at) => ({
            databaseId: 100 + at,
            conclusion: "success",
            createdAt: `2026-12-0${at + 1}T02:35:00Z`,
            event: at === 0 ? "schedule" : "pull_request",
          })),
        ]);
      }
      const jobs = /runs\/(\d+)\/jobs/.exec(joined);
      if (jobs) {
        const run = Number(jobs[1]);
        const list = systems.flatMap(([runner, parts]) =>
          Array.from({ length: parts }, (_, at) => ({
            id:
              run * 100 +
              at +
              (runner === "ubuntu-latest" ? 0 : runner === "windows-latest" ? 10 : 20),
            name: `E2E (${runner}, app-${at + 1})`,
            conclusion: runner === failing ? "failure" : "success",
          })),
        );
        return JSON.stringify({ total: list.length, jobs: list });
      }
      const log = /jobs\/(\d+)\/logs/.exec(joined);
      if (log) {
        const id = Number(log[1]);
        const run = Math.floor(id / 100);
        const spec = `app/s${id % 10}.spec.ts`;
        return [
          line(LINUX, `  ✓    1 [app] › ${spec}:1:1 › a test (${seconds(run)}s)`),
          line(LINUX, "  1 passed (1.0m)"),
        ].join("\n");
      }
      throw new Error(`Unexpected gh call: ${joined}`);
    };
    return { gh, calls };
  }

  it("takes each spec's median over each system's runs, and writes the file", async () => {
    const { gh, calls } = fakeGh(3, (run) => (run - 99) * 10);
    let written: Durations | undefined;
    const printed: string[] = [];
    await main(["--runs", "3"], {
      gh,
      print: (text) => printed.push(text),
      write: (durations) => {
        written = durations;
      },
      specs: () => [],
    });
    const threeRuns = { runs: 3, from: "2026-12-01T02:35:00Z", to: "2026-12-03T02:35:00Z" };
    expect(written?.measured).toEqual({ linux: threeRuns, windows: threeRuns, macos: threeRuns });
    // Runs 100, 101 and 102 time each spec at 10, 20 and 30 s: the median is 20.
    expect(written?.seconds.linux).toEqual({
      "app/s0.spec.ts": 20,
      "app/s1.spec.ts": 20,
      "app/s2.spec.ts": 20,
      "app/s3.spec.ts": 20,
    });
    expect(Object.keys(written?.seconds.macos ?? {})).toHaveLength(GROUPS.macos);
    expect(calls.some((call) => call.includes("runs/99/"))).toBe(false);
    expect(printed.at(-1)).toMatch(/^Wrote e2e\/app-durations\.json, in \d+ GitHub API calls\.$/);
    // Each part's slowest run is run 102's 30 s.
    expect(printed).toContain("  macos: 3 runs of 5 parts, against 30 minutes:");
    expect(printed).toContain("    app-5: 30 s in run 102, 1.7%");
  });

  it("with --check, prints the headroom, writes nothing, and fails when a part is over", async () => {
    // 1200 s is 77% of Linux's and Windows' 26 minutes, and 67% of macOS's 30.
    const { gh } = fakeGh(3, () => 1200);
    const printed: string[] = [];
    let wrote = false;
    await expect(
      main(["--runs", "3", "--check"], {
        gh,
        print: (text) => printed.push(text),
        write: () => {
          wrote = true;
        },
      }),
    ).rejects.toThrow("An app part's slowest run took over 75% of its limit.");
    expect(wrote).toBe(false);
    expect(printed).toContain("    app-1: 1200 s in run 100, 76.9%, over");
    expect(printed).toContain("    app-1: 1200 s in run 100, 66.7%");
    expect(printed.at(-1)).toMatch(
      /^Measured in \d+ GitHub API calls; e2e\/app-durations\.json is unchanged\.$/,
    );
  });

  it("with --check, fails when a system's headroom is unknown", async () => {
    // Every macOS part fails: its times are kept from the file, but nothing measures its headroom.
    const { gh } = fakeGh(3, () => 60, "macos-latest");
    const printed: string[] = [];
    await expect(
      main(["--runs", "3", "--check"], {
        gh,
        print: (text) => printed.push(text),
        write: () => undefined,
        existing: () => before,
      }),
    ).rejects.toThrow("A system's headroom is unknown");
    expect(printed).toContain(
      "Warning: macos's headroom is unknown: no passing run of its 5 parts in the last 100 runs and the nightly ones before them.",
    );
  });

  it("reads macOS's times from the nightly runs, which the latest runs hold few of (#2910)", async () => {
    // As CI is now: pull requests have no macOS parts, and one night is among the latest runs.
    const latest = fakeGh(3, () => 10);
    const calls: string[] = [];
    const gh: GhAsync = async (args) => {
      const joined = args.join(" ");
      calls.push(joined);
      if (joined.includes("--event schedule")) {
        return JSON.stringify(
          [100, 201, 202, 203].map((id) => ({
            databaseId: id,
            conclusion: id === 201 ? "cancelled" : "success",
            createdAt: "2026-11-20T02:35:00Z",
            event: "schedule",
          })),
        );
      }
      const run = /runs\/(\d+)\/jobs/.exec(joined)?.[1];
      const out = await latest.gh(args);
      if (run !== "101" && run !== "102") return out;
      const { jobs } = JSON.parse(out) as { jobs: Job[] };
      const own = jobs.filter((job) => !job.name.includes("macos"));
      return JSON.stringify({ total: own.length, jobs: own });
    };
    let written: Durations | undefined;
    await main(["--runs", "3"], {
      gh,
      print: () => undefined,
      write: (durations) => {
        written = durations;
      },
    });
    expect(written?.measured.macos.runs).toBe(3);
    expect(written?.measured.windows.runs).toBe(3);
    expect(calls.filter((call) => call.includes("runs/100/jobs"))).toHaveLength(1);
    expect(calls.some((call) => call.includes("runs/201/jobs"))).toBe(false);
  });

  it("with --check, passes when every part is within 75%", async () => {
    const { gh } = fakeGh(3, () => 60);
    let wrote = false;
    await main(["--runs", "3", "--check"], {
      gh,
      print: () => undefined,
      write: () => {
        wrote = true;
      },
    });
    expect(wrote).toBe(false);
  });

  it("stops before reading the logs when they'd pass the budget", async () => {
    const { gh, calls } = fakeGh(3, () => 10);
    // Each of the 3 runs' app parts, on every system.
    const parts = 3 * (GROUPS.linux + GROUPS.windows + GROUPS.macos);
    await expect(
      main(["--runs", "3", "--max-calls", "20"], {
        gh,
        print: () => undefined,
        write: () => undefined,
      }),
    ).rejects.toThrow(
      `Reading the logs of ${parts} parts would take ${parts} more GitHub API calls`,
    );
    expect(calls.some((call) => call.includes("/logs"))).toBe(false);
  });

  /** The file as it was: Windows measured on 1 Nov. */
  const before: Durations = {
    measured: {
      linux: { runs: 10, from: "2026-11-01T02:35:00Z", to: "2026-11-01T02:35:00Z" },
      windows: { runs: 10, from: "2026-11-01T02:35:00Z", to: "2026-11-01T02:35:00Z" },
      macos: { runs: 10, from: "2026-11-01T02:35:00Z", to: "2026-11-01T02:35:00Z" },
    },
    seconds: { linux: {}, windows: { "app/old.spec.ts": 42 }, macos: {} },
  };

  it("keeps a system's times when none of its runs passed, and measures the others", async () => {
    const { gh } = fakeGh(3, () => 10, "windows-latest");
    let written: Durations | undefined;
    const printed: string[] = [];
    await main(["--runs", "3"], {
      gh,
      print: (text) => printed.push(text),
      write: (durations) => {
        written = durations;
      },
      existing: () => before,
    });
    expect(written?.seconds.windows).toEqual({ "app/old.spec.ts": 42 });
    expect(written?.measured.windows).toEqual(before.measured.windows);
    expect(written?.measured.linux.runs).toBe(3);
    expect(printed).toContain(
      "windows: no run of the last 100, nor of the nights before them, had every app part pass; its times are kept, from 2026-11-01 to 2026-11-01.",
    );
  });

  it("keeps the time given by hand to a spec on disk that no measured run has yet (#2910)", async () => {
    const { gh } = fakeGh(3, () => 10);
    let written: Durations | undefined;
    const printed: string[] = [];
    await main(["--runs", "3"], {
      gh,
      print: (text) => printed.push(text),
      write: (durations) => {
        written = durations;
      },
      existing: () => ({
        ...before,
        seconds: {
          linux: {},
          windows: {},
          macos: { "app/gone.spec.ts": 5, "app/new-half.spec.ts": 300, "app/s0.spec.ts": 99 },
        },
      }),
      specs: () => ["app/new-half.spec.ts", "app/s0.spec.ts", "app/untimed.spec.ts"],
    });
    const macos = written?.seconds.macos ?? {};
    // A measured time wins, and a spec that's gone is dropped.
    expect(macos).toMatchObject({ "app/new-half.spec.ts": 300, "app/s0.spec.ts": 10 });
    expect(Object.keys(macos)).toHaveLength(GROUPS.macos + 1);
    expect(written?.seconds.linux).not.toHaveProperty("app/new-half.spec.ts");
    expect(printed).toContain(
      "macos: no measured run has app/new-half.spec.ts yet: the time in the file is kept.",
    );
  });

  it("writes nothing when no system was measured, or one has nothing to keep", async () => {
    const none = fakeGh(0, () => 10);
    let written = false;
    const write = () => {
      written = true;
    };
    await expect(
      main([], { gh: none.gh, print: () => undefined, write, existing: () => before }),
    ).rejects.toThrow("nothing measured, and the file is unchanged");
    const noWindows = fakeGh(3, () => 10, "windows-latest");
    await expect(
      main(["--runs", "3"], {
        gh: noWindows.gh,
        print: () => undefined,
        write,
        existing: () => undefined,
      }),
    ).rejects.toThrow("had every windows app part pass, and the file has no times for it to keep");
    expect(written).toBe(false);
  });
});
