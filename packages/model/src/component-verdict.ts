import { z } from "zod";
import {
  COMPONENT_PROBLEMS_MAX,
  componentProblemSchema,
  isProblemError,
} from "./component-problems.js";
import { componentDraftSchema } from "./components.js";

const problemsSchema = z.array(componentProblemSchema).max(COMPONENT_PROBLEMS_MAX).readonly();

/**
 * What the check of a component's source finds (C8, #2166): it passed, with all of it that a site
 * keeps and what's worth knowing; or it's refused, and why, the errors first.
 *
 * **Passing is no trust.** Whether its code may be drawn is decided as for any other (ADR 0028
 * point 2).
 */
export const componentVerdictSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("passed"),
    /** What was checked: to be added as it is, never with a source read again. */
    draft: componentDraftSchema,
    warnings: problemsSchema.refine((all) => !all.some(isProblemError)),
  }),
  z.strictObject({
    status: z.literal("refused"),
    problems: problemsSchema.refine((all) => all.some(isProblemError)),
  }),
]);
