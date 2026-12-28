import { describe, expect, it } from "vitest";
import { MAX_REPORTED_WARNINGS, reportedWarningsSchema } from "../shared/ipc/site.js";
import { reportedWarnings } from "./reported-warnings.js";

describe("reportedWarnings", () => {
  it("keeps the first ones to the limit, each text cut to its own, and says how many there were", () => {
    const warning = {
      code: "item-faulty" as const,
      page: "p".repeat(2_000),
      detail: "d".repeat(3_000),
      place: "header" as const,
    };
    const reported = reportedWarnings(Array(MAX_REPORTED_WARNINGS + 2).fill(warning));

    expect(reported.warnings).toHaveLength(MAX_REPORTED_WARNINGS);
    expect(reported.warningCount).toBe(MAX_REPORTED_WARNINGS + 2);
    expect(reportedWarningsSchema.safeParse(reported).success).toBe(true);
    expect(reportedWarnings([])).toEqual({ warnings: [], warningCount: 0 });
  });
});
