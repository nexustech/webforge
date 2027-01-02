import type { CodeProblem, CodeVerdict } from "@webforge/commands";
import contract from "@webforge/component/contract.d.ts?raw";
import type { ComponentProblem } from "@webforge/model";
import { problemWords } from "@webforge/site-components/catalogue-data";
import type { CheckResult } from "../../shared/ipc/components.js";

// What an AI that writes a section or an element of the site's own is told (C10, #2169): how one is
// written, and what the check says of one. Loaded when first asked for: the guide is long, and few
// sites' owners ask for one.

/** The guide's last line: without it, whoever reads it was given only part. */
export const GUIDE_END = "END OF THE GUIDE";

/**
 * How a component is written, for `componentGuide`: the contract's own file, whole. An AI app or a
 * small model may cut a long answer, which can't be seen from here, so it says how to tell.
 */
export const componentGuide = [
  `This guide is whole only if its last line is "${GUIDE_END}". If it isn't, you were given only part of it: don't write or change a component, and tell the person you can't make this one.`,
  "It's the types of @webforge/component, with how to write a component in their comments. Import nothing else.",
  contract,
  GUIDE_END,
].join("\n\n");

/** `problem` as an AI is told it: every line that has it, and the component's own words apart. */
const told = (problem: ComponentProblem): CodeProblem => ({
  problem: problemWords(problem),
  ...(problem.line === undefined ? {} : { lines: [problem.line, ...(problem.alsoOn ?? [])] }),
  ...(problem.details === undefined ? {} : { textFromTheCode: problem.details }),
});

/** What main's check of a component's code gave, as the command layer takes it. */
export function verdictOf(result: CheckResult): CodeVerdict {
  switch (result.status) {
    case "passed":
      return { status: "passed", draft: result.draft, warnings: result.warnings.map(told) };
    case "refused":
      return { status: "refused", problems: result.problems.map(told) };
    // The types alone, which no AI's check asks for: no verdict.
    case "read":
    case "failed":
      return { status: "failed" };
  }
}
