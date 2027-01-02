import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  type Asked,
  checkedNames,
  choosable,
  expectedFrom,
  failedLine,
  fitting,
  MOST_ROUNDS,
  readAsked,
  readFailedLines,
  readReport,
  roundsThatFit,
  runChosen,
  type Start,
} from "./e2e-chosen.js";

const [ADD, LONG, LINKS, FIT] = [
  "app/add.spec.ts",
  "app/long.spec.ts",
  "export/links.spec.ts",
  "app/dialog-fit/960-dark.spec.ts",
];
const FILES = [ADD, LONG, LINKS, FIT, "export/templates.spec.ts"];

type How = "passed" | "failed" | "skipped" | "unreached" | "interrupted";
type Case = { file: string; title?: string; project?: string; went: How[] };

/** Playwright 1.64's JSON report of `cases`, with what it says when it runs out of time. */
function report(cases: readonly Case[], { timedOut = false, errors = [] as string[] } = {}) {
  const status = { passed: "expected", failed: "unexpected", skipped: "skipped" } as const;
  return JSON.stringify({
    config: {},
    suites: cases.map(({ file, title = "works", project = "app", went }) => ({
      title: file,
      file,
      specs: [],
      suites: [
        {
          title: "a group",
          file,
          specs: went.map((how) => ({
            title,
            file,
            tests: [
              {
                projectName: project,
                status: how === "unreached" || how === "interrupted" ? "skipped" : status[how],
                expectedStatus: how === "skipped" ? "skipped" : "passed",
                results: how === "unreached" ? [] : [{ status: how, duration: 1 }],
              },
            ],
          })),
        },
      ],
    })),
    errors: [
      ...(timedOut
        ? [
            "\u001b[31mTimed out waiting 720s for the test suite to run\u001b[39m",
            "\u001b[31mTimed out waiting 720s for the teardown for test suite to run\u001b[39m",
          ]
        : []),
      ...errors,
    ].map((message) => ({ message })),
  });
}

type Played = { report?: string; code?: number | null; takes?: number };

/** Runs `asked`, each start of Playwright going as `plays` says in turn. */
function run(asked: Partial<Asked>, plays: readonly Played[]) {
  const began: Start[] = [];
  const log: string[] = [];
  const summary: string[] = [];
  let clock = 0;
  const passed = runChosen(
    { names: [ADD], system: "linux", browsers: ["chromium"], seconds: {}, ...asked },
    {
      files: FILES,
      playwright: (start) => {
        const play = plays[began.length];
        if (play === undefined) throw new Error("Playwright wasn't expected to start again");
        began.push(start);
        clock += (play.takes ?? 60) * 1000;
        return { report: play.report, code: play.code === undefined ? 0 : play.code };
      },
      now: () => clock,
      log: (line) => log.push(line),
      summary: (markdown) => summary.push(markdown),
    },
  );
  const said = log.filter((line) => line.startsWith("::"));
  return { passed, began, log, said: said.join("\n"), summary: summary.join("\n") };
}

const good = (file = ADD, times = 1, project = "app"): string =>
  report([{ file, project, went: Array<How>(times).fill("passed") }]);
const option = (start: Start | undefined, name: string) =>
  start?.args.find((arg) => arg.startsWith(`--${name}=`))?.split("=")[1];

describe("the names it takes", () => {
  it("are test files on disk, from e2e/ or the repository's root, each once", () => {
    expect(checkedNames([ADD, `e2e/${LINKS}`, `e2e/${ADD}`], FILES)).toEqual([ADD, LINKS]);
    const onDisk = choosable(fileURLToPath(new URL("../../e2e", import.meta.url)));
    expect(onDisk).toContain(FIT);
    expect(onDisk).toContain("export/carousel.spec.ts");
    // Every one there is can be named.
    expect(checkedNames(onDisk, onDisk)).toEqual(onDisk);
  });

  it.each([
    "app/gone.spec.ts",
    "app/.*",
    "app",
    "--project=app",
    "app/launch.ts",
    "../app/add.spec.ts",
    "app/a b.spec.ts",
    `app/a"$(id)'.spec.ts`,
    "app/a\n::error::b.spec.ts",
  ])("are refused, even when there's such a file, for %j", (name) => {
    expect(() => checkedNames([ADD, name], FILES)).toThrow(JSON.stringify(name));
    if (!name.endsWith("gone.spec.ts")) {
      expect(() => checkedNames([name], [...FILES, name])).toThrow("Not a test file");
    }
    expect(() => run({ names: [name] }, [])).toThrow("Not a test file");
  });

  it("can't be none", () => {
    expect(() => checkedNames([], FILES)).toThrow("No test file is named");
  });
});

describe("what fits", () => {
  const seconds = { "app/a.spec.ts": 100, "app/b.spec.ts": 200, "app/c.spec.ts": 300 };
  const files = Object.keys(seconds);

  it("leaves out the longest files first, until the rest fit", () => {
    const plain = expectedFrom(seconds, 1, 1);
    const three = { rounds: 3, minutes: 12, keepOne: false };
    expect(fitting(files, plain, three)).toEqual({
      run: ["app/a.spec.ts"],
      left: files.slice(1).toReversed(),
    });
    // The app slowed takes longer: 2 rounds of all three are 1,200 s, and 1,440 s slowed.
    const two = { rounds: 2, minutes: 20, keepOne: false };
    expect(fitting(files, plain, two).left).toEqual([]);
    expect(fitting(files, expectedFrom(seconds, 3, 1), two).left).toEqual(["app/c.spec.ts"]);
  });

  it("keeps the shortest when one always runs, and none otherwise", () => {
    const most = expectedFrom({ "app/a.spec.ts": 5000, "app/b.spec.ts": 6000 }, 1, 1);
    const own = files.slice(0, 2);
    const fit = { rounds: 1, minutes: 12 };
    expect(fitting(own, most, { ...fit, keepOne: true }).run).toEqual(["app/a.spec.ts"]);
    expect(fitting(own, most, { ...fit, keepOne: false }).run).toEqual([]);
  });

  it("gives as many rounds as the first one's time allows, up to the most", () => {
    expect(roundsThatFit(5)).toBe(MOST_ROUNDS);
    expect(roundsThatFit(100)).toBe(7);
    expect(roundsThatFit(700)).toBe(1);
    expect(roundsThatFit(900)).toBe(1);
  });
});

describe("Playwright's report", () => {
  it("counts each test's runs, by project, file and titles", () => {
    const { tests, stopped, errors } = readReport(
      report([{ file: "app\\add.spec.ts", went: ["passed", "failed", "passed", "interrupted"] }]),
    );
    const name = "[app] › app/add.spec.ts › a group › works";
    expect(tests).toEqual([{ file: ADD, name, passed: 2, failed: 1, skipped: 0, unfinished: 1 }]);
    expect({ stopped, errors }).toEqual({ stopped: false, errors: [] });
  });

  it("tells running out of time from any other error", () => {
    const outcome = readReport(report([], { timedOut: true, errors: ["No tests found"] }));
    expect(outcome).toMatchObject({ stopped: true, errors: ["No tests found"] });
  });

  it("knows running out of time in any step of Playwright's, not in the tests alone", () => {
    for (const step of ["load tests", "clear output", "global setup"]) {
      const words = `Timed out waiting 14.2s for the ${step} to run`;
      expect(readReport(report([], { errors: [words] }))).toMatchObject({
        stopped: true,
        errors: [],
      });
    }
  });

  it("says a failed test in a line pnpm e2e:github reads back", () => {
    const [test] = readReport(report([{ file: ADD, went: ["failed", "passed"] }])).tests;
    const line = test === undefined ? "" : failedLine(test);
    expect(line).toBe("Failed 1 of 2: [app] › app/add.spec.ts › a group › works");
    expect(readFailedLines(["Failed to start", line, line])).toEqual([line]);
  });
});

describe("a pull request's files on Linux", () => {
  it("run once, then as many times as fit, the app slowed", () => {
    const { passed, began, said, summary } = run({}, [
      { report: good(), takes: 100 },
      { report: good(ADD, 6), takes: 500 },
    ]);
    expect(passed).toBe(true);
    expect(began.map((start) => start.name)).toEqual(["first-app", "later-app"]);
    expect(began.map((start) => option(start, "repeat-each"))).toEqual(["1", "6"]);
    expect(began.map((start) => start.env.WEBFORGE_E2E_CPU_SLOWDOWN)).toEqual(["3", "3"]);
    // 12 minutes for the first, and 20 in all.
    expect(began.map((start) => option(start, "global-timeout"))).toEqual(["720000", "1100000"]);
    expect(began[0]?.args.slice(1)).toEqual([
      ...["--project=app", "--repeat-each=1", "/e2e/app/add\\.spec\\.ts$"],
    ]);
    expect(said).toContain("1 tests passed, 7 rounds, the app 3 times slower");
    expect(summary).toContain("**Chosen tests.** 1 tests passed, 7 rounds");
  });

  it("open the exported sites at their usual speed, in a start of their own", () => {
    const { began } = run({ names: [LINKS, ADD] }, [
      ...[{ report: good() }, { report: good(LINKS, 1, "export-chromium") }],
      ...[{ report: good(ADD, 5) }, { report: good(LINKS, 5, "export-chromium") }],
    ]);
    const exported = began[1];
    expect(exported?.args).toContain("--project=export-chromium");
    expect(exported?.args.join(" ")).not.toContain("export-setup");
    expect(exported?.env).toEqual({ WEBFORGE_EXPORT_TEMPLATES: "0" });
    // What the app's part took comes off the round's limit.
    expect(option(exported, "global-timeout")).toBe("660000");
  });

  it("don't start what has only seconds left, and don't fail for it", () => {
    const { passed, began, said } = run({ names: [LINKS, ADD] }, [{ report: good(), takes: 710 }]);
    expect(began.map((start) => start.name)).toEqual(["first-app"]);
    expect(passed).toBe(true);
    expect(said).toContain("The first round didn't finish in 12 minutes");
  });

  it("export the sites once, for every round, and don't count that as a test", () => {
    const { began, said } = run({ names: [LINKS] }, [
      {
        report: report([
          { file: "export/export.setup.ts", went: ["passed"], project: "export-setup" },
          { file: LINKS, went: ["passed"], project: "export-chromium" },
        ]),
        takes: 100,
      },
      { report: good(LINKS, 6, "export-chromium") },
    ]);
    expect(began.map(({ args }) => args.includes("--no-deps"))).toEqual([false, true]);
    expect(said).toContain("1 tests passed, 7 rounds");
  });

  it("fail for a test that fails one round, saying how often and that a re-run is no answer", () => {
    const later = report([
      { file: ADD, went: ["passed", "passed", "failed", "passed", "passed", "passed"] },
    ]);
    const { passed, said, log } = run({}, [
      { report: good(), takes: 100 },
      { report: later, code: 1 },
    ]);
    expect(passed).toBe(false);
    expect(log).toContain("Failed 1 of 7: [app] › app/add.spec.ts › a group › works");
    expect(said).toContain("::error title=A test failed::");
    expect(said).toContain("passing on a re-run doesn't mend it");
    expect(said).toContain("pnpm e2e:github app/add.spec.ts --repeat 10 --slowed 3");
  });

  it("go on to the other rounds when the first has a failure, to say how often it fails", () => {
    const { passed, log } = run({}, [
      { report: report([{ file: ADD, went: ["failed"] }]), code: 1, takes: 360 },
      { report: good() },
    ]);
    expect(passed).toBe(false);
    expect(log.join("\n")).toContain("Failed 1 of 2: ");
  });

  it("pass, saying so in the summary too, when the first round runs out of time", () => {
    const stopped = report([{ file: ADD, went: ["interrupted"] }], { timedOut: true });
    const { passed, began, said, summary } = run({}, [{ report: stopped, code: 1, takes: 720 }]);
    expect(passed).toBe(true);
    expect(began).toHaveLength(1);
    const why = "The first round didn't finish in 12 minutes, so these files weren't repeated";
    expect(said).toContain(why);
    expect(summary).toContain(why);
    expect(said).not.toContain("title=Chosen tests::");
  });

  it("fail when a test failed before the first round ran out of time", () => {
    const stopped = report(
      [
        { file: ADD, went: ["failed"] },
        { file: ADD, title: "other", went: ["unreached"] },
      ],
      { timedOut: true },
    );
    expect(run({}, [{ report: stopped, code: 1, takes: 720 }]).passed).toBe(false);
  });

  it("pass, saying how many rounds each had, when the later rounds run out of time", () => {
    const { passed, said } = run({}, [
      { report: good(), takes: 100 },
      {
        report: report([{ file: ADD, went: ["passed", "passed", "interrupted", "unreached"] }], {
          timedOut: true,
        }),
        code: 1,
      },
    ]);
    expect(passed).toBe(true);
    expect(said).toContain("3 to 7 rounds, stopped at 20 minutes");
  });

  it("aren't run at all when too long to repeat, or one of dialog-fit's, which is said", () => {
    const long = run({ names: [LONG], seconds: { [LONG]: 250 } }, []);
    expect(long).toMatchObject({ passed: true, began: [] });
    expect(long.summary).toContain(`they had their usual run alone: ${LONG}`);
    const fit = run({ names: [FIT, ADD] }, [{ report: good(), takes: 720 }]);
    expect(fit.said).toContain("dialog-fit isn't repeated");
    expect(fit.began[0]?.args.join(" ")).not.toContain("dialog-fit");
  });

  it("pass when every test in them is for another system, saying nothing was tried", () => {
    const skipped = report([{ file: ADD, went: ["skipped"] }]);
    const { passed, said } = run({}, [{ report: skipped, takes: 720 }]);
    expect(passed).toBe(true);
    expect(said).toContain("Every test is skipped on linux in app/add.spec.ts");
  });
});

describe("a pull request's files on macOS", () => {
  const macos = { system: "macos", browsers: ["chromium", "firefox", "webkit"] } as const;

  it("run once at their usual speed, dialog-fit's too, in every browser", () => {
    const { passed, began, said } = run({ ...macos, names: [FIT, LINKS] }, [
      { report: good(FIT) },
      { report: good(LINKS, 1, "export-webkit") },
    ]);
    expect(passed).toBe(true);
    expect(began[0]?.env.WEBFORGE_E2E_CPU_SLOWDOWN).toBe("1");
    expect(began[1]?.args).toEqual(
      expect.arrayContaining(["chromium", "firefox", "webkit"].map((b) => `--project=export-${b}`)),
    );
    expect(began[1]?.env.DEBUG).toBe("pw:browser");
    expect(said).toContain("2 tests passed, 1 round:");
  });

  it("leave out the longest that don't fit, but never the last one", () => {
    const seconds = { [LONG]: 900, [ADD]: 800 };
    const { began, said } = run({ ...macos, names: [LONG, ADD], seconds }, [{ report: good() }]);
    expect(began[0]?.args.at(-1)).toContain("add");
    expect(began[0]?.args.join(" ")).not.toContain("long");
    expect(said).toContain(`they next run on macOS at night: ${LONG}`);
  });

  it("pass when they run out of time, naming those that didn't finish in the summary", () => {
    const stopped = report(
      [
        { file: ADD, went: ["passed"] },
        { file: LONG, went: ["passed", "unreached"] },
      ],
      { timedOut: true },
    );
    // The exported site's part then has no time left, and isn't started.
    const names = [ADD, LONG, LINKS];
    const { passed, began, said, summary } = run({ ...macos, names }, [
      { report: stopped, code: 1, takes: 720 },
    ]);
    expect(passed).toBe(true);
    expect(began).toHaveLength(1);
    for (const text of [said, summary]) {
      expect(text).toContain(`next run on macOS at night: ${LONG}, ${LINKS}`);
    }
  });

  it("fail for a failed test, giving the command that tries it there again", () => {
    const { passed, said } = run({ ...macos }, [
      { report: report([{ file: ADD, went: ["failed"] }]), code: 1 },
    ]);
    expect(passed).toBe(false);
    expect(said).toContain("pnpm e2e:github app/add.spec.ts --os macos");
    expect(said).not.toContain("slowed 3 times on purpose");
  });
});

describe("files named by hand", () => {
  const byHand = { repeat: 5, slowed: 2 };

  it("run as often and as slowly as asked, in one start, dialog-fit's too", () => {
    const { passed, began } = run({ byHand, names: [FIT] }, [{ report: good(FIT, 5) }]);
    expect(passed).toBe(true);
    expect(option(began[0], "repeat-each")).toBe("5");
    expect(option(began[0], "global-timeout")).toBe(String(35 * 60_000));
    expect(began[0]?.env.WEBFORGE_E2E_CPU_SLOWDOWN).toBe("2");
  });

  it("open every browser asked for, and every template's site when it's theirs", () => {
    const names = ["export/templates.spec.ts"];
    const asked = { byHand, names, system: "windows", browsers: ["chromium", "msedge"] } as const;
    const { began } = run(asked, [{ report: good(names[0], 5, "export-msedge") }]);
    expect(began[0]?.args).toContain("--project=export-msedge");
    expect(began[0]?.env.WEBFORGE_EXPORT_TEMPLATES).toBe("1");
  });

  it("are refused when they'd take too long", () => {
    const asked = { byHand: { repeat: 20, slowed: 1 }, seconds: { [ADD]: 61 } };
    expect(() => run(asked, [])).toThrow("20.3 minutes of tests, over the 20");
  });

  it("fail when stopped at the limit, whatever had passed", () => {
    const stopped = report([{ file: ADD, went: ["passed", "unreached"] }], { timedOut: true });
    const { passed, said } = run({ byHand }, [{ report: stopped, code: 1 }]);
    expect(passed).toBe(false);
    expect(said).toContain("The tests didn't finish in 35 minutes");
  });

  it("fail when nothing in a file was tried", () => {
    const skipped = report([{ file: ADD, went: ["skipped", "skipped"] }]);
    const { passed, said } = run({ byHand }, [{ report: skipped }]);
    expect(passed).toBe(false);
    expect(said).toContain("::error title=The chosen tests didn't run as they should::Every test");
  });
});

describe("a run that went wrong", () => {
  it.each([
    ["a file has no tests", { report: report([]) }, "No test was found in app/add.spec.ts"],
    ["Playwright left no report", { code: 1 }, "Playwright left no report"],
    ["Playwright failed with every test passed", { report: good(), code: 1 }, "ended with code 1"],
    ["Playwright was ended", { report: good(), code: null }, "ended with code null"],
    ["it says an error", { report: report([], { errors: ["Oh no"] }), code: 1 }, "Oh no"],
  ])("fails when %s", (_, play, why) => {
    const { passed, said } = run({}, [{ takes: 700, ...play }]);
    expect(passed).toBe(false);
    expect(said).toContain(why);
  });
});

describe("what the job asks", () => {
  const env = { RUNNER_OS: "macOS", CHOSEN: `["e2e/${ADD}"]`, BROWSERS: "chromium firefox" };

  it("is read from its environment", () => {
    const asked = { names: [`e2e/${ADD}`], system: "macos", browsers: ["chromium", "firefox"] };
    // A pull request's run has no inputs.
    expect(readAsked({ ...env, BY_HAND: "false", REPEAT: "", SLOWED: "" })).toEqual(asked);
    expect(readAsked({ ...env, BY_HAND: "true", REPEAT: "10", SLOWED: "3" })).toEqual({
      ...asked,
      byHand: { repeat: 10, slowed: 3 },
    });
  });

  it("opens the exported sites in Edge too on Windows, which comes with it", () => {
    const windows = { ...env, RUNNER_OS: "Windows", BY_HAND: "false" };
    expect(readAsked(windows).browsers).toEqual(["chromium", "firefox", "msedge"]);
  });

  it("is refused when it isn't on offer", () => {
    const hand = { ...env, BY_HAND: "true", REPEAT: "10", SLOWED: "3" };
    expect(() => readAsked({ ...hand, REPEAT: "1000" })).toThrow("repeat takes 1, 5, 10, 20");
    expect(() => readAsked({ ...hand, SLOWED: "0" })).toThrow("slowed takes 1, 2, 3");
    expect(() => readAsked({ ...env, RUNNER_OS: "Plan9" })).toThrow("RUNNER_OS");
  });
});
