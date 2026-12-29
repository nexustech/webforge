import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sourcesMatching } from "@webforge/test-utils/sources";
import { scaledTestTimeout, tempDirFactory } from "@webforge/test-utils/vitest";
import { LEAST, LimitReader, type Suite } from "@webforge/tools/lib/short-limits";
import { describe, expect, it, vi } from "vitest";

const root = fileURLToPath(new URL("../..", import.meta.url));
const tempDir = tempDirFactory("webforge-short-limits-");

/** The problems found in `text`, a file of `suite`'s, beside `others`, by their path. */
function problems(suite: Suite, text: string, others: Record<string, string> = {}): string[] {
  const folder = tempDir();
  for (const [path, source] of Object.entries(others)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), source);
  }
  return new LimitReader(folder)
    .shortLimits("app/a.spec.ts", text, suite)
    .map(({ line, where, problem }) => `${line} ${where} ${problem}`);
}

describe("limits that are too short", () => {
  it.each<[Suite, string, string]>([
    [
      "e2e",
      "await expect(a).toBeVisible({ timeout: 5_000 });",
      "1 timeout is 5000 ms, under 30000",
    ],
    ["e2e", "await expect.poll(read, { timeout: 5_000 }).toBe(1);", "1 timeout is 5000 ms"],
    ["e2e", "await expect(async () => {}).toPass({ timeout: 5_000 });", "1 timeout is 5000 ms"],
    ["e2e", 'await page.waitForEvent("x", { timeout: 5_000 });', "1 timeout is 5000 ms"],
    ["e2e", "options.timeout = 5_000;", "1 timeout is 5000 ms"],
    ["e2e", "page.setDefaultTimeout(5_000);", "1 setDefaultTimeout is 5000 ms, under 30000"],
    ["e2e", "test.setTimeout(30_000);", "1 setTimeout is 30000 ms, under 60000"],
    ["e2e", "info.setTimeout(30_000);", "1 setTimeout is 30000 ms, under 60000"],
    [
      "e2e",
      "test.describe.configure({ timeout: 30_000 });",
      "1 configure is 30000 ms, under 60000",
    ],
    [
      "e2e",
      'defineConfig({ testDir: ".", timeout: 30_000 });',
      "1 timeout is 30000 ms, under 60000",
    ],
    ["e2e", "defineConfig({ expect: { timeout: 5_000 } });", "1 timeout is 5000 ms, under 30000"],
    ["unit", 'it("a", async () => {}, 5_000);', "1 it is 5000 ms, under 60000"],
    ["unit", 'it("a", { timeout: 5_000 }, async () => {});', "1 it is 5000 ms, under 60000"],
    ["unit", 'test("a", async () => {}, 5_000);', "1 test is 5000 ms, under 60000"],
    ["unit", 'it.skipIf(windows)("a", async () => {}, 5_000);', "1 it is 5000 ms, under 60000"],
    ["unit", 'it.each([1])("a", async () => {}, 5_000);', "1 it is 5000 ms, under 60000"],
    ["unit", 'describe("a", { timeout: 5_000 }, () => {});', "1 describe is 5000 ms, under 60000"],
    ["unit", "beforeAll(async () => {}, 5_000);", "1 beforeAll is 5000 ms, under 60000"],
    ["unit", "vi.setConfig({ testTimeout: 5_000 });", "1 testTimeout is 5000 ms, under 60000"],
    ["unit", "go({ expect: { poll: { timeout: 1_000 } } });", "1 poll is 1000 ms, under 10000"],
    ["unit", "vi.setConfig({ hookTimeout: 5_000 });", "1 hookTimeout is 5000 ms, under 60000"],
    ["unit", 'it("a", async () => {}, 90_000);', "1 it isn't scaled to the run's load"],
    ["unit", "await waitFor(done, { timeout: 5_000 });", "1 waitFor is 5000 ms, under 10000"],
    ["unit", "await vi.waitFor(done, 5_000);", "1 waitFor is 5000 ms, under 10000"],
    ["unit", "await vi.waitUntil(done, { timeout: 500 });", "1 waitUntil is 500 ms, under 10000"],
    ["unit", "await expect.poll(read, { timeout: 500 }).toBe(1);", "1 poll is 500 ms, under 10000"],
    ["unit", 'await screen.findByRole("x", {}, { timeout: 2000 });', "1 findByRole is 2000 ms"],
    ["unit", 'await screen.findAllByText("x", {}, { timeout: 2000 });', "1 findAllByText is 2000"],
    ["unit", "await fetch(url, { signal: AbortSignal.timeout(20_000) });", "1 timeout is 20000 ms"],
    ["unit", "expect(Date.now() - started).toBeLessThan(500);", "1 toBeLessThan is 500 ms"],
    [
      "e2e",
      "expect(performance.now() - a).toBeLessThanOrEqual(500);",
      "1 toBeLessThanOrEqual is 500",
    ],
    [
      "unit",
      "const took = Date.now() - a;\nexpect(took).toBeLessThan(500);",
      "2 toBeLessThan is 500",
    ],
    // Written any way, in a file with nothing else that names a limit.
    ["unit", 'it("a", () => {}, 5 * 1_000);', "1 it is 5000 ms"],
    ["unit", 'const limit = 500;\nit("a", () => {}, limit);', "2 it is 500 ms"],
    ["unit", 'it("a", () => {}, 50);', "1 it is 50 ms"],
    ["unit", 'it("a", draws, 500);', "1 it is 500 ms"],
    ["unit", 'let limit = 500;\nit("a", () => {}, limit);', "2 it can't be shown to be 60000"],
    ["unit", 'it("a", () => {}, ci ? 500 : 900);', "1 it can't be shown to be 60000"],
    ["unit", "beforeAll(load, 500);", "1 beforeAll is 500 ms"],
    ["unit", "await vi.waitFor(done, 50);", "1 waitFor is 50 ms"],
    ["unit", "await vi.waitFor(done, 5 * 100);", "1 waitFor is 500 ms"],
    ["unit", "const LIMIT = 500;\nawait vi.waitFor(done, LIMIT);", "2 waitFor is 500 ms"],
    ["unit", 'const W = { timeout: 500 };\nawait screen.findByText("x", {}, W);', "is 500 ms"],
    [
      "unit",
      "let took = 0;\ntook = Date.now() - a;\nexpect(took).toBeLessThan(500);",
      "3 toBeLessThan is 500",
    ],
    [
      "unit",
      "{ const took = Date.now() - a; }\n{ const took = Date.now() - b;\nexpect(took).toBeLessThan(500); }",
      "3 toBeLessThan is 500",
    ],
  ])("refuses, in %s tests, %s", (suite, text, problem) => {
    const found = problems(suite, text);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain(problem);
  });

  it.each<[string, string]>([
    ["a constant", "const T = 5_000;\ngo({ timeout: T });"],
    ["a shorthand", "const timeout = 5_000;\ngo({ timeout });"],
    ["a constant's constant", "const S = 1_000;\nconst T = 5 * S;\ngo({ timeout: T });"],
    ["a scaled number", "go({ timeout: timeForRun(5_000) });"],
    ["a constant object's", "const W = { timeout: 5_000 };\ngo({ timeout: W.timeout });"],
    ["one of a spread", "go({ ...rest, timeout: 5_000 });"],
    ["the last of two", "go({ timeout: 30_000, timeout: 5_000 });"],
    ["a sum", "go({ timeout: 2_000 + 3_000 });"],
    ["the longer of two short ones", "go({ timeout: Math.max(1_000, 5_000) });"],
  ])("reads the number behind %s", (_way, text) => {
    expect(problems("e2e", text).join("\n")).toContain("timeout is 5000 ms, under 30000");
  });

  it("follows a constant into the file it's imported from, under another name too", () => {
    const others = { "app/budget.ts": "export const OPEN_WAIT = 5_000;" };
    for (const [imported, name] of [
      ["OPEN_WAIT", "OPEN_WAIT"],
      ["OPEN_WAIT as WAIT", "WAIT"],
    ]) {
      const text = `import { ${imported} } from "./budget.js";\ngo({ timeout: ${name} });`;
      expect(problems("e2e", text, others)).toEqual(["2 timeout is 5000 ms, under 30000"]);
    }
  });

  it.each<[string, Suite, string]>([
    ["a parameter", "e2e", "const go = (ms) => wait({ timeout: ms });"],
    ["a variable", "e2e", "let ms = 60_000;\nms = 1;\nwait({ timeout: ms });"],
    ["two of a name", "e2e", "{ const T = 1; }\n{ const T = 60_000; }\nwait({ timeout: T });"],
    ["a missing file's", "e2e", 'import { T } from "./gone.js";\nwait({ timeout: T });'],
    ["a package's constant", "unit", 'import { LONG } from "x";\nit("a", () => {}, LONG);'],
  ])("refuses one it can't work out: %s", (_what, suite, text) => {
    expect(problems(suite, text).join("\n")).toContain("can't be shown to be");
  });
});

describe("limits it leaves alone", () => {
  it.each<[string, Suite, string]>([
    ["a long wait", "e2e", "await expect(a).toBeVisible({ timeout: 30_000 });"],
    ["a long test", "e2e", "test.setTimeout(60_000);"],
    ["none", "e2e", "await expect(a).toBeVisible();"],
    ["a reason", "e2e", 'go({ timeout: shortLimit(500, "may not open") });'],
    ["a reason's constant", "e2e", 'const T = shortLimit(500, "x");\ngo({ timeout: T });'],
    ["a scaled reason", "e2e", 'go({ timeout: timeForRun(shortLimit(500, "x")) });'],
    ["the longer of a long one", "e2e", "go({ timeout: Math.max(30_000, given) });"],
    ["a timer", "e2e", "setTimeout(done, 500);\nwindow.setTimeout(done, 500);"],
    ["a pause", "e2e", "await page.waitForTimeout(500);"],
    ["an idle callback's", "e2e", "requestIdleCallback(done, { timeout: 500 });"],
    ["a scaled test", "unit", 'it("a", async () => {}, scaledTestTimeout(90_000));'],
    ["a test's reason", "unit", 'it("a", async () => {}, shortLimit(500, "x"));'],
    ["a named function", "unit", 'it("a", draws);\nit.each(ROWS)("a", draws);'],
    ["an app's own setting", "unit", "open({ timeout: 20 });"],
    ["a poll of the app's", "unit", "poll({ timeout: 20 });"],
    ["a long wait", "unit", "await waitFor(done, { timeout: 10_000 });"],
    ["a wait's other option", "unit", "await waitFor(done, { interval: 50 });"],
    ["a wait's reason", "unit", 'await vi.waitFor(done, shortLimit(500, "x"));'],
    ["a query's own options", "unit", 'await screen.findByText("x", OPTIONS);'],
    ["a name that is itself", "unit", "let n = 1;\nn = n + 1;\nexpect(n).toBeLessThan(5);"],
    [
      "how many",
      "unit",
      "const all = [Date.now()];\nexpect(all.filter(Boolean).length).toBeLessThan(5);",
    ],
    ["a size", "unit", "expect(box.width).toBeLessThan(500);"],
    ["a time over a time", "unit", "expect((now() - a) / (Date.now() - b)).toBeLessThan(3);"],
  ])("%s, in %s tests", (_what, suite, text) => {
    expect(problems(suite, text)).toEqual([]);
  });
});

// The least a limit may be, and the few files left out (ADR 0014 §6).
describe("the repository's tests (#3099)", () => {
  // Some 1,600 files read and parsed: 6 s alone, a minute on a busy computer.
  const READ = scaledTestTimeout(180_000);
  const found = (suite: Suite, pathspecs: readonly string[]) => {
    const files = sourcesMatching(root, ".", pathspecs);
    const reader = new LimitReader(root);
    return {
      paths: files.map((file) => file.path),
      short: files
        .flatMap((file) => reader.shortLimits(file.path, file.text, suite))
        .map((each) => `${each.file}:${each.line} ${each.where} ${each.problem}`),
    };
  };

  it(
    "gives every short limit in the app's, the exported site's and the stories' tests a reason",
    () => {
      // `e2e/perf` measures how long the app takes against a budget: that is what it checks.
      const { paths, short } = found("e2e", [
        "e2e/*.ts",
        ":!e2e/perf",
        ":!e2e/playwright.perf.config.ts",
      ]);
      expect(paths).toEqual(
        expect.arrayContaining([
          "e2e/app/budget.ts",
          "e2e/app/dialog-fit/round.ts",
          "e2e/export/exported-site.spec.ts",
          "e2e/playwright.config.ts",
          "e2e/visual/stories.spec.ts",
        ]),
      );
      expect(short).toEqual([]);
    },
    READ,
  );

  it(
    "gives every short limit in the unit tests a reason, and scales each test's own",
    () => {
      const { paths, short } = found("unit", [
        "*.test.ts",
        "*.test.tsx",
        "*.test-helper.ts",
        "*vitest.config.ts",
        "vitest.*.ts",
        // Hands each wait the limit its caller gave.
        ":!vitest.wait-for.ts",
        ":!e2e",
        ":!bench",
      ]);
      expect(paths).toEqual(
        expect.arrayContaining([
          "apps/desktop/src/renderer/App.test.tsx",
          "packages/publish/src/publisher-contract.test-helper.ts",
          "tools/src/short-limits.test.ts",
          "tools/vitest.config.ts",
          "vitest.load.ts",
        ]),
      );
      expect(short).toEqual([]);
    },
    READ,
  );
});

// What a test that sets nothing gets. Read from the configs as Playwright and Vitest load them.
describe("the limits every test has (#3099)", () => {
  it("are long enough that only a hung unit test meets them", ({ task }) => {
    expect(task.timeout).toBeGreaterThanOrEqual(scaledTestTimeout(LEAST.test));
  });

  it("come from the one place in every project", () => {
    const configs = sourcesMatching(root, "defineProject\\(", ["*vitest.config.ts"]);
    expect(configs.length).toBeGreaterThan(15);
    const without = configs.filter((config) => !/\.\.\.SCALED_TIMEOUTS\b/.test(config.text));
    expect(without.map((config) => config.path)).toEqual([]);
  });

  it("let a unit test's wait that sets none go on past Vitest's own second", async () => {
    const started = Date.now();
    await vi.waitFor(() => expect(Date.now() - started).toBeGreaterThan(1_500));
    const again = Date.now();
    await expect.poll(() => Date.now() - again).toBeGreaterThan(1_500);
  });

  it("reach vi.waitFor in every project whose tests call it", () => {
    const tests = sourcesMatching(root, "vi\\.waitFor\\(", ["*.test.ts", "*.test.tsx", ":!e2e"]);
    const configs = sourcesMatching(root, "defineProject\\(", ["*vitest.config.ts"]);
    const calling = configs.filter((config) =>
      tests.some((test) => test.path.startsWith(`${dirname(config.path)}/`)),
    );
    expect(calling.length).toBeGreaterThan(3);
    const without = calling.filter((config) => !config.text.includes("vitest.wait-for.ts"));
    expect(without.map((config) => config.path)).toEqual([]);
  });

  it("are Playwright's in the app and the exported site, and CI stops a part after 10 failures", () => {
    const configs = ["./playwright.config.ts", "./playwright.packaged.config.ts"];
    const script = `Promise.all(${JSON.stringify(configs)}.map((c) => import(c))).then((all) => console.log(JSON.stringify(all.map(({ default: c }) => [c.expect?.timeout, c.maxFailures]))))`;
    const hook = new URL("./ts-imports.ts", import.meta.url).href;
    const read = (env: NodeJS.ProcessEnv) =>
      JSON.parse(
        execFileSync(process.execPath, ["--import", hook, "--input-type=module", "-e", script], {
          cwd: join(root, "e2e"),
          env,
          encoding: "utf8",
        }),
      );
    const { CI: _, ...here } = process.env;
    expect(read(here)).toEqual([
      [LEAST.wait, 0],
      [LEAST.wait, null],
    ]);
    expect(read({ ...here, CI: "true" })[0]).toEqual([LEAST.wait, 10]);
  });
});
