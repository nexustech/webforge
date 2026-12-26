import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ciJobs, needsOf } from "./lib/ci-jobs.test-helper.js";

const jobs = ciJobs(
  readFileSync(fileURLToPath(new URL("../../.github/workflows/ci.yml", import.meta.url)), "utf8"),
);

describe("what ci.yml's jobs wait for (#2860)", () => {
  it('has "CI passed" wait for every job, so none can fail unseen', () => {
    // `full-pass` and `report-nightly` run after it, on what it found.
    const after = ["passed", "full-pass", "report-nightly"];
    const others = [...jobs.keys()].filter((name) => !after.includes(name));
    // The jobs were read, whatever the file's layout: a reader that finds none proves nothing.
    expect(others).toEqual(
      expect.arrayContaining(["changes", "unit", "e2e-linux", "e2e-linux-export", "perf"]),
    );
    expect(needsOf(jobs.get("passed")).toSorted()).toEqual(others.toSorted());
    expect(needsOf(jobs.get("report-nightly"))).toEqual(["passed"]);
  });

  it("has Firefox and WebKit wait for the exported site alone, not the app's tests", () => {
    expect(needsOf(jobs.get("export-browsers"))).toEqual(["changes", "e2e-linux-export"]);
    expect(jobs.get("e2e-linux-export")).toContain("\n        part: [export]\n");
  });
});
