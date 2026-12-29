import { BEHAVIOUR_FILES } from "./behaviours/index.js";
import type { BehaviourName } from "./schema.js";

/**
 * The source of each `webforge.js` behaviour, by name: one plain, readable classic script per file
 * of `behaviours/` (decisions X1, X4), named after the file. Each is a self-contained IIFE, so the
 * pipeline can concatenate the ones a site needs. Adding a behaviour is adding its file and running
 * `pnpm behaviours`, which writes `behaviours/index.ts` (R7): plain strings, so the package loads
 * without Vite, in Node too.
 */
export const BEHAVIOUR_SCRIPTS: Readonly<Record<BehaviourName, string>> = BEHAVIOUR_FILES;

/**
 * The behaviours that need `same-link` beside them (#2984): each shows what a link goes to, and hears
 * from it when the link is followed again. `behavioursUsedBy` adds it, so a component names
 * only its own.
 */
export const NEED_SAME_LINK: readonly BehaviourName[] = ["carousel", "tabs"];
