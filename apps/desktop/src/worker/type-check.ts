import { fileURLToPath } from "node:url";
import { runInThread } from "./in-thread.js";

// Entry of the type check (#2167, ADR 0028 point 8): a utility process that only reads the types of
// a site's own components, with TypeScript, whose source may be hostile. It starts with the code
// view and ends with it.

/** The most memory a check's own objects can take: twice what the longest usual one does. */
const MEMORY_MB = 256;

runInThread(fileURLToPath(import.meta.url), MEMORY_MB, () => import("./type-check-thread.js"));
