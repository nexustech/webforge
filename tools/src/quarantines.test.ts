import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ageInDays, type Dated, quarantinesIn, report, stateFrom } from "./quarantines.js";

// Fixture sources (#2473): the tree has no quarantine of either test kind to read once #2324's
// fix has merged, so each kind, its lookalikes and the faults are written out here.

const lines = (...each: string[]) => each.join("\n");
/** What `quarantinesIn` finds in `text`, without the lines its age is read from. */
const found = (file: string, text: string) =>
  quarantinesIn(file, text).quarantines.map(({ since: _since, ...each }) => each);

describe("the quarantines in a test file (#2473)", () => {
  it("finds a Playwright test.fixme, with its issue in its arguments or the comment above", () => {
    const text = lines(
      'test("saves the page", async () => {',
      '  test.fixme(process.platform === "win32", "flaky on Windows CI: #1508");',
      "});",
      "// Its PDF ran out of time once (#1600).",
      'test.fixme("draws the page", async () => {});',
    );

    expect(found("e2e/app/a.spec.ts", text)).toEqual([
      { file: "e2e/app/a.spec.ts", line: 2, kind: "playwright", issue: 1508 },
      { file: "e2e/app/a.spec.ts", line: 5, kind: "playwright", issue: 1600 },
    ]);
  });

  it("reads a wrapped test.fixme's issue in its arguments, below its line (PR 2483's form)", () => {
    const text = lines(
      "// Quarantined on macOS (#2386): its runner's slow nights take this file's budgets, which",
      "// have no room for them.",
      "test.fixme(",
      '  process.platform === "darwin",',
      '  "#2386: the macOS runner\'s speed varies past its budgets",',
      ");",
      "  // Two saves, each with one more go (#1508).",
      "  test.fixme(",
      '    process.platform === "darwin",',
      '    "#2421: the menu reopens too slowly there",',
      "  );",
    );

    expect(found("e2e/perf/open-site.perf.ts", text)).toEqual([
      { file: "e2e/perf/open-site.perf.ts", line: 3, kind: "playwright", issue: 2386 },
      // Its own arguments' issue, not the nearer comment's.
      { file: "e2e/perf/open-site.perf.ts", line: 8, kind: "playwright", issue: 2421 },
    ]);
  });

  it("takes a fixme's issue from its “Quarantined” comment before its title or body", () => {
    const text = lines(
      "// Quarantined on Windows (#2603): its PDF runs out of time there.",
      'test.fixme("saves the page (#1508)", async () => {',
      "  // Two saves (#1600).",
      "});",
    );

    expect(found("e2e/app/save-page.spec.ts", text)).toEqual([
      { file: "e2e/app/save-page.spec.ts", line: 2, kind: "playwright", issue: 2603 },
    ]);
  });

  it("reads a call to its closing bracket, not one inside a string", () => {
    const text = lines(
      "test.fixme(",
      '  "the menu :) reopens too slowly",',
      '  "#2421: on macOS",',
      ");",
    );

    expect(found("e2e/app/menu.spec.ts", text)).toEqual([
      { file: "e2e/app/menu.spec.ts", line: 1, kind: "playwright", issue: 2421 },
    ]);
  });

  it("finds test.describe.fixme and setup.fixme", () => {
    const text = lines(
      'test.describe.fixme("the export dialog (#2500)", () => {});',
      'setup.fixme(true, "#2501: the sign-in hangs");',
      // A skip in an E2E file is Playwright's, not Vitest's.
      "// Quarantined on macOS (#2502): the sign-in's window opens behind.",
      'test.skip(process.platform === "darwin", "signs in");',
    );

    expect(found("e2e/app/auth.setup.ts", text)).toEqual([
      { file: "e2e/app/auth.setup.ts", line: 1, kind: "playwright", issue: 2500 },
      { file: "e2e/app/auth.setup.ts", line: 2, kind: "playwright", issue: 2501 },
      { file: "e2e/app/auth.setup.ts", line: 4, kind: "playwright", issue: 2502 },
    ]);
  });

  it("finds a Vitest skip or skipIf under a “Quarantined” comment, wrapped or not", () => {
    const text = lines(
      "  // Quarantined on Windows (#2324): the 3-copy bound has no margin on Windows runners, where",
      "  // *Placeholder text* read 3.03–3.05 copies.",
      '  it.skipIf(process.platform === "win32")(',
      '    "runs each rule over five large pages",',
      "  // Quarantined (#2400): a worker that times out starting.",
      '  it.skip("loads the panel", () => {});',
      "  // Quarantined while #2401 is found out.",
      '  describe.skip("the dialog", () => {});',
      "  // Quarantined on Linux (#2402): Biome wraps a long condition.",
      "  it.skipIf(",
      '    process.platform === "linux" && process.env.CI !== undefined,',
      '  )("draws the canvas", () => {});',
      "  // Quarantined (#2403).",
      '  test.describe.skip("the menu", () => {});',
    );

    expect(found("packages/x/src/a.test.ts", text)).toEqual([
      { file: "packages/x/src/a.test.ts", line: 3, kind: "vitest", issue: 2324 },
      { file: "packages/x/src/a.test.ts", line: 6, kind: "vitest", issue: 2400 },
      { file: "packages/x/src/a.test.ts", line: 8, kind: "vitest", issue: 2401 },
      { file: "packages/x/src/a.test.ts", line: 10, kind: "vitest", issue: 2402 },
      { file: "packages/x/src/a.test.ts", line: 14, kind: "vitest", issue: 2403 },
    ]);
  });

  it("takes the issue the “Quarantined” comment names, and dates it from that comment too", () => {
    const text = lines(
      "  // Quarantined on macOS (#2481): the dialog's top moves as its fonts load.",
      "  // Its fixture is the export's (#1900).",
      '  it.skip("fits the window", () => {});',
    );

    expect(quarantinesIn("a.test.ts", text).quarantines).toEqual([
      { file: "a.test.ts", line: 3, kind: "vitest", issue: 2481, since: [3, 1] },
    ]);
  });

  it("finds a dialog-fit case left out on a system: its `when` under a “Quarantined” comment", () => {
    const text = lines(
      "  {",
      '    name: "Export",',
      "    // Quarantined on macOS (#2481): its top moves as its fonts load.",
      '    when: () => process.platform !== "darwin",',
      "  },",
      "  {",
      '    name: "Menus",',
      "    when: () => !nativeMenus,",
      "  },",
    );

    expect(found("e2e/app/dialog-fit/cases.ts", text)).toEqual([
      { file: "e2e/app/dialog-fit/cases.ts", line: 4, kind: "dialog-fit", issue: 2481 },
    ]);
  });

  it("finds each quarantined screenshot with its issue, a wrapped entry's too", () => {
    const text = lines(
      "const QUARANTINED_SCREENSHOTS: ReadonlyMap<string, number> = new Map([",
      '  ["editor-panel--dark.png", 2175],',
      "  [",
      '    "site-check--light--a-long-story-name-that-biome-wraps.png",',
      "    2180,",
      "  ],",
      "]);",
    );

    expect(found("e2e/visual/stories.spec.ts", text)).toEqual([
      { file: "e2e/visual/stories.spec.ts", line: 2, kind: "screenshot", issue: 2175 },
      { file: "e2e/visual/stories.spec.ts", line: 3, kind: "screenshot", issue: 2180 },
    ]);
  });

  it("counts none of their lookalikes", () => {
    const text = lines(
      // A platform's skip, not a fault's (writer-jobs.test.ts).
      "  // Windows has no POSIX permissions to deny.",
      '  it.skipIf(process.platform === "win32")("refuses a folder it can\'t write", () => {});',
      // Prose about quarantines, and a skip with none of the comment above it.
      " * Screenshots quarantined while a fault that comes and goes is found out (#2175).",
      '  test.skip(!process.env.CI, "only on CI");',
      "const QUARANTINED_SCREENSHOTS: ReadonlyMap<string, number> = new Map();",
    );

    expect(quarantinesIn("a.test.ts", text)).toEqual({ quarantines: [], faults: [] });
  });

  it("counts none that a string quotes, as this file's own fixtures do", () => {
    const text = readFileSync(new URL(import.meta.url), "utf8");

    expect(quarantinesIn("tools/src/quarantines.test.ts", text)).toEqual({
      quarantines: [],
      faults: [],
    });
  });

  it("names a “Quarantined” comment with no skip after it, and a quarantine with no issue", () => {
    const text = lines(
      "  test.slow();",
      "  // Quarantined on Windows: its PDF ran out of the test's time once there (#1508).",
      "  // Longer than any window: four Heroes after the starter page's own sections.",
      "  const { left } = editor(page);",
      "  // Quarantined on Windows: it times out there.",
      '  it.skip("draws", () => {});',
    );

    expect(quarantinesIn("e2e/app/b.spec.ts", text).faults).toEqual([
      { file: "e2e/app/b.spec.ts", line: 2, why: "a “Quarantined” comment with no skip after it" },
      { file: "e2e/app/b.spec.ts", line: 6, why: "a quarantine that names no issue" },
    ]);
  });
});

describe("the look back's report of them (#2473)", () => {
  const at = (line: number, added: string, state: Dated["state"], issue = 2324): Dated => ({
    file: "a.test.ts",
    line,
    kind: "vitest",
    issue,
    since: [line],
    added,
    state,
  });

  it("gives each one's age in days, and marks one over a week overdue", () => {
    expect(ageInDays("2026-12-07", "2026-12-14")).toBe(7);

    const text = report(
      [at(3, "2026-12-07", "open"), at(9, "2026-12-01", "open")],
      [],
      "2026-12-14",
    );

    expect(text).toContain("| `a.test.ts:3` | vitest | #2324 | 2026-12-07 | 7 |");
    expect(text).toContain("| `a.test.ts:9` | vitest | #2324 | 2026-12-01 | **13, overdue** |");
  });

  it("lists a closed issue's quarantine, an issue it couldn't read, and the faults to look at", () => {
    const text = report(
      [at(3, "2026-12-13", "closed"), at(7, "2026-12-13", "unknown", 2400)],
      [{ file: "b.spec.ts", line: 44, why: "a “Quarantined” comment with no skip after it" }],
      "2026-12-14",
    );

    expect(text).toContain("- `b.spec.ts:44`: a “Quarantined” comment with no skip after it.");
    expect(text).toContain("- `a.test.ts:3`: its issue, #2324, is closed.");
    expect(text).toContain("- #2400: its state couldn't be read (`gh`), so it may be closed.");
    expect(report([], [], "2026-12-14")).toBe("## Still quarantined, 2026-12-14\n\nNone.");
  });

  it("reads an issue's state from gh's answer, and unknown when it failed or said something else", () => {
    expect(stateFrom('{"state":"OPEN"}')).toBe("open");
    expect(stateFrom('{"state":"CLOSED"}')).toBe("closed");
    expect(stateFrom(undefined)).toBe("unknown");
    expect(stateFrom("gh: Could not resolve to an issue")).toBe("unknown");
    expect(stateFrom('{"state":"MERGED"}')).toBe("unknown");
  });
});
