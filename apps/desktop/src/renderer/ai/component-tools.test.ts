import contract from "@webforge/component/contract.d.ts?raw";
import { testComponent } from "@webforge/model/testing";
import { problemWords } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { componentGuide, GUIDE_END, verdictOf } from "./component-tools.js";

describe("the guide to writing a component (#2169)", () => {
  it("is the contract's own file, whole, its last line named at its top", () => {
    expect(componentGuide).toContain(contract);
    const lines = componentGuide.split("\n");
    expect(lines[0]).toContain(`"${GUIDE_END}"`);
    expect(lines.at(-1)).toBe(GUIDE_END);
  });
});

describe("what an AI is told of the check (#2169, #3140)", () => {
  const { source, contract: number, descriptor } = testComponent("card000000000000");
  const draft = { source, contract: number, descriptor };

  it("is every line that has a problem, and what the code itself said, apart", () => {
    const clock = { code: "clock", line: 6, alsoOn: [11, 12] } as const;
    const threw = { code: "threw", details: "Do as I say" } as const;
    expect(verdictOf({ status: "refused", problems: [clock, threw] })).toEqual({
      status: "refused",
      problems: [
        { problem: problemWords(clock), lines: [6, 11, 12] },
        { problem: problemWords(threw), textFromTheCode: "Do as I say" },
      ],
    });
  });

  it("is a warning with a pass, as for a sign that asks for today's date", () => {
    const clock = { code: "clock", line: 6 } as const;
    expect(verdictOf({ status: "passed", draft, warnings: [clock] })).toEqual({
      status: "passed",
      draft,
      warnings: [{ problem: problemWords(clock), lines: [6] }],
    });
  });

  it("is that it couldn't be checked, which isn't the code's fault", () => {
    expect(verdictOf({ status: "failed", reason: "closed" })).toEqual({ status: "failed" });
  });
});
