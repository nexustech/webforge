import { readFileSync } from "node:fs";
import { counted } from "@webforge/tools/lib/ci-runs";
import { describe, expect, it } from "vitest";
import { LAST_JOB, type Options, parseArgs, runOnGitHub } from "./e2e-github.js";

const COMMIT = "a".repeat(40);
const OTHER = "b".repeat(40);
const ON_DISK = ["app/add.spec.ts", "export/links.spec.ts"];
const SECONDS = { linux: { "app/add.spec.ts": 30 }, windows: {}, macos: {} };
const parse = (...argv: string[]) => parseArgs(argv, ON_DISK, SECONDS);

type Job = { name: string; conclusion: string };
const RUNNER = "Chosen E2E (macos-latest)";
const jobs = (conclusion: string): Job[] => [
  { name: "Changes", conclusion: "success" },
  { name: "Check", conclusion: "skipped" },
  { name: RUNNER, conclusion },
  { name: LAST_JOB, conclusion },
];

/** A pushed branch, and a run of it that has ended at its second look. */
function world(
  given: {
    status?: string;
    pushed?: string;
    conclusion?: string;
    jobs?: Job[];
    log?: string;
    refuses?: boolean;
  } = {},
) {
  const { conclusion = "success", pushed = COMMIT } = given;
  const calls: string[][] = [];
  const lines: string[] = [];
  let looks = 0;
  let clock = 0;
  const io = {
    log: (line: string) => lines.push(line),
    pause: async (ms: number) => {
      clock += ms;
    },
    now: () => clock,
    git: (args: readonly string[]) => {
      if (args[0] === "branch") return "feat/a\n";
      if (args[0] === "status") return given.status ?? "";
      if (args[0] === "rev-parse") return `${COMMIT}\n`;
      return pushed === "" ? "" : `${pushed}\trefs/heads/feat/a\n`;
    },
    gh: counted(
      async (args) => {
        calls.push([...args]);
        const path = args.find((arg) => arg.startsWith("repos/")) ?? "";
        if (path.endsWith("/dispatches")) return JSON.stringify({ workflow_run_id: 7 });
        if (path.endsWith("/logs")) return given.log ?? "";
        const ended = looks > 1;
        if (path.includes("/jobs?")) {
          if (given.refuses) throw new Error("gh: Forbidden (HTTP 403)");
          looks++;
          return JSON.stringify(
            (given.jobs ?? jobs(conclusion)).map((job, id) => ({
              id,
              name: job.name,
              status: ended ? "completed" : "in_progress",
              conclusion: ended ? job.conclusion : null,
              html_url: `https://github.com/o/r/job/${id}`,
            })),
          );
        }
        return JSON.stringify({
          status: ended ? "completed" : "in_progress",
          conclusion: ended ? conclusion : null,
          head_sha: COMMIT,
          html_url: "https://github.com/o/r/actions/runs/7",
        });
      },
      1000,
      "",
      async () => undefined,
    ),
  };
  const started = () => calls.filter((args) => args.some((arg) => arg.includes("/dispatches")));
  return { io, lines, started };
}

const OPTIONS: Options = {
  files: ON_DISK,
  os: "macos",
  byHand: { repeat: 10, slowed: 3 },
};

describe("its arguments", () => {
  it("are test files, run once on Linux unless it's told otherwise", () => {
    expect(parse("app/add.spec.ts", "e2e\\export\\links.spec.ts")).toEqual({
      files: ON_DISK,
      os: "linux",
      byHand: { repeat: 1, slowed: 1 },
    });
    expect(
      parse("./e2e/app/add.spec.ts", "--os", "macos", "--repeat", "10", "--slowed", "3"),
    ).toEqual({ files: ["app/add.spec.ts"], os: "macos", byHand: { repeat: 10, slowed: 3 } });
  });

  it("are a run to pick up, alone", () => {
    expect(parse("--run", "7")).toEqual({ run: "7" });
    expect(() => parse("--run", "7/../8")).toThrow("--run takes a run's number");
    expect(() => parse("--run", "7", "app/add.spec.ts")).toThrow("give it nothing else");
    expect(() => parse("--run", "7", "--os", "macos")).toThrow("give it nothing else");
  });

  it.each([
    [["app/gone.spec.ts"], "Not a test file"],
    [[], "No test file is named"],
    [["app/add.spec.ts", "--os", "beos"], "--os takes linux, windows, macos"],
    [["app/add.spec.ts", "--repeat", "3"], "repeat takes 1, 5, 10, 20"],
    [["app/add.spec.ts", "--slowed", "9"], "slowed takes 1, 2, 3"],
    // 30 s, 1.2 times longer slowed, 20 times; with 12 s, ten times over, in four browsers.
    [["app/add.spec.ts", "export/links.spec.ts", "--repeat", "20", "--slowed", "3"], undefined],
    [["export/links.spec.ts", "--os", "windows", "--repeat", "20"], undefined],
  ])("are checked before anything starts: %j", (argv, why) => {
    if (why === undefined) expect(() => parse(...argv)).not.toThrow();
    else expect(() => parse(...argv)).toThrow(why);
  });

  it("are refused when the tests would take too long", () => {
    const seconds = { ...SECONDS, linux: { "app/add.spec.ts": 300 } };
    expect(() => parseArgs(["app/add.spec.ts", "--repeat", "5"], ON_DISK, seconds)).toThrow(
      "over the 20 one run takes",
    );
  });
});

describe("a run", () => {
  it("is started with what was asked, waited for, and said to have passed", async () => {
    const { io, lines, started } = world();
    await runOnGitHub(io, OPTIONS);
    expect(started()).toEqual([
      expect.arrayContaining([
        ...["ref=feat/a", "inputs[only]=e2e", "inputs[os]=macos"],
        ...["inputs[specs]=app/add.spec.ts export/links.spec.ts"],
        ...["inputs[repeat]=10", "inputs[slowed]=3"],
      ]),
    ]);
    expect(lines).toContain("Started run 7. If this is stopped: pnpm e2e:github --run 7");
    expect(lines).toContain(`  ${RUNNER}: success`);
    expect(lines.at(-1)).toBe("Every chosen test passed, every time.");
  });

  it("is picked up, whatever has changed here since", async () => {
    const { io, lines, started } = world({ status: " M a.ts\0", pushed: OTHER });
    await runOnGitHub(io, { run: "7" });
    expect(started()).toEqual([]);
    expect(lines.at(-1)).toContain("passed");
  });

  it.each([
    ["a change isn't committed", { status: " M a.ts\0" }, "aren't committed"],
    ["the branch isn't on GitHub", { pushed: "" }, "isn't on GitHub"],
    ["GitHub has another commit", { pushed: OTHER }, "is at bbbbbbbbb on GitHub"],
  ])("isn't started when %s", async (_, given, why) => {
    const { io, started } = world(given);
    await expect(runOnGitHub(io, OPTIONS)).rejects.toThrow(why);
    expect(started()).toEqual([]);
  });

  it("that failed names each test, how often it failed, and where the report is", async () => {
    const line = "Failed 3 of 10: [app] › app/add.spec.ts › adds";
    const log = `2026-12-31T00:00:00.0000000Z ${line}\n  1 failed\n    [app] › app/add.spec.ts:3:1 › adds \n`;
    const { io } = world({ conclusion: "failure", log });
    const error = await runOnGitHub(io, OPTIONS).catch(String);
    expect(error).toContain(`${RUNNER}: failure`);
    expect(error).toContain(`  ${line}`);
    expect(error).not.toContain("add.spec.ts:3:1");
    expect(error).not.toContain(LAST_JOB);
    expect(error).toContain(
      "gh run download 7 --name playwright-report-macos-latest-chosen --dir <folder>",
    );
  });

  it("that failed before its tests names no report", async () => {
    const early = [
      { name: "Changes", conclusion: "failure" },
      { name: RUNNER, conclusion: "skipped" },
      { name: LAST_JOB, conclusion: "failure" },
    ];
    const { io } = world({ conclusion: "failure", jobs: early });
    const error = await runOnGitHub(io, OPTIONS).catch(String);
    expect(error).toContain("Changes: failure");
    expect(error).not.toContain("gh run download");
  });

  it("that was cancelled, or is another kind, is said to be", async () => {
    const cancelled = world({ conclusion: "cancelled" });
    await expect(runOnGitHub(cancelled.io, OPTIONS)).rejects.toThrow("Run 7 was cancelled");
    const other = world({ jobs: [{ name: "CI passed", conclusion: "success" }] });
    await expect(runOnGitHub(other.io, { run: "7" })).rejects.toThrow("isn't one of chosen tests");
  });

  it("that GitHub won't speak of can be picked up later", async () => {
    const { io } = world({ refuses: true });
    await expect(runOnGitHub(io, OPTIONS)).rejects.toThrow("pnpm e2e:github --run 7");
  });
});

describe("the root script", () => {
  it("runs this file, without claiming the machine", () => {
    const { scripts } = JSON.parse(
      readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
    ) as { scripts: Record<string, string> };
    expect(scripts["e2e:github"]).toBe("node tools/src/e2e-github.ts");
  });

  it("looks for the names ci.yml gives", () => {
    const ci = readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
    expect(ci).toContain(`inputs.only == 'e2e' && '${LAST_JOB}'`);
    expect(ci).toContain(`\n    name: Chosen E2E (\${{ matrix.os }})\n`);
    expect(ci).toContain(`name: playwright-report-\${{ matrix.os }}-\${{ matrix.part }}\n`);
  });
});
