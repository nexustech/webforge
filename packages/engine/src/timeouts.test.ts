import { scaledTestTimeout } from "@webforge/test-run";
import { describe, expect, it } from "vitest";

describe("this package's test timeouts (ADR 0014, #531)", () => {
  it("are scaled to the run's workers, never shorter than CI's", () => {
    // Through the helper a test that sets its own uses (#2467): it reads the scale the package's
    // vitest.config.ts provides, and throws if it provides none.
    expect(scaledTestTimeout(1_000)).toBeGreaterThanOrEqual(1_000);
  });
});
