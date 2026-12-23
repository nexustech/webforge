import { describe, expect, it } from "vitest";
import { reactCompiled, scaled, scaledTestTimeout } from "./index.js";

describe("what a run provides its tests (ADR 0014, #2467)", () => {
  it("scales a test's timeout to the run's workers, never shorter than CI's", () => {
    expect(scaledTestTimeout(1_000)).toBeGreaterThanOrEqual(1_000);
  });

  it("tells a package that provides no scale, rather than giving CI's timeout", () => {
    expect(scaled(1_500, 2)).toBe(3_000);
    expect(() => scaled(1_500, undefined)).toThrow(/No timeoutScale provided/);
  });

  it("says the code wasn't compiled by the React Compiler, in this package's plain run", () => {
    expect(reactCompiled()).toBe(false);
  });
});
