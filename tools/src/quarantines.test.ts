import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ageInDays, type Dated, quarantinesIn, report } from "./quarantines.js";

// Fixture sources (#2473): the tree has no quarantine of either test kind to read once #2324's
// fix has merged, so each kind, its lookalikes and the faults are written out here.

const lines = (...each: string[]) => each.join("\n");

describe("the quarantines in a test file (#2473)", () => {
  it("finds a Playwright test.fixme, with its issue in it or in the comment above", () => {
    const text = lines(
      'test("saves the page", async () => {',
      '  test.fixme(process.platform === "win32", "flaky on Windows CI: #1508");',
      "});",
      "// Its PDF ran out of time once (#1600).",
      'test.fixme("draws the page", async () => {});',
    );

    expect(quarantinesIn("e2e/app/a.spec.ts", text).quarantines).toEqual([
      { file: "e2e/app/a.spec.ts", line: 2, kind: "playwright", issue: 1508 },
      { file: "e2e/app/a.spec.ts", line: 5, kind: "playwright", issue: 1600 },
    ]);
  });

  it("finds a Vitest skip or skipIf under a “Quarantined” comment naming its issue", () => {
    const text = lines(
      "  // Quarantined on Windows (#2324): the 3-copy bound has no margin on Windows runners, where",
      "  // *Placeholder text* read 3.03–3.05 copies.",
      '  it.skipIf(process.platform === "win32")(',
      '    "runs each rule over five large pages",',
      "  // Quarantined (#2400): a worker that times out starting.",
      '  it.skip("loads the panel", () => {});',
      "  // Quarantined while #2401 is found out.",
      '  describe.skip("the dialog", () => {});',
    );

    expect(quarantinesIn("packages/x/src/a.test.ts", text).quarantines).toEqual([
      { file: "packages/x/src/a.test.ts", line: 3, kind: "vitest", issue: 2324 },
      { file: "packages/x/src/a.test.ts", line: 6, kind: "vitest", issue: 2400 },
      { file: "packages/x/src/a.test.ts", line: 8, kind: "vitest", issue: 2401 },
    ]);
  });

  it("finds each quarantined screenshot with its issue", () => {
    const text = lines(
      "const QUARANTINED_SCREENSHOTS: ReadonlyMap<string, number> = new Map([",
      '  ["editor-panel--dark.png", 2175],',
      '  ["site-check--light.png", 2180],',
      "]);",
    );

    expect(quarantinesIn("e2e/visual/stories.spec.ts", text).quarantines).toEqual([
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
  const at = (line: number, added: string, state: Dated["state"]): Dated => ({
    file: "a.test.ts",
    line,
    kind: "vitest",
    issue: 2324,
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

  it("lists a closed issue's quarantine and the faults to look at, and says when there's none", () => {
    const text = report(
      [at(3, "2026-12-13", "closed")],
      [{ file: "b.spec.ts", line: 44, why: "a “Quarantined” comment with no skip after it" }],
      "2026-12-14",
    );

    expect(text).toContain("- `b.spec.ts:44`: a “Quarantined” comment with no skip after it.");
    expect(text).toContain("- `a.test.ts:3`: its issue, #2324, is closed.");
    expect(report([], [], "2026-12-14")).toBe("## Still quarantined, 2026-12-14\n\nNone.");
  });
});
