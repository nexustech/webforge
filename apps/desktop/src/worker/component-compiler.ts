import { fileURLToPath } from "node:url";
import { runInThread } from "./in-thread.js";

// Entry of the component compiler (6.22, ADR 0028 point 1): a utility process that only compiles a
// site's own components, whose source may be hostile.

/** The most memory a compile's own objects can take: eight times what the longest usual one does. */
const MEMORY_MB = 256;

runInThread(
  fileURLToPath(import.meta.url),
  MEMORY_MB,
  () => import("./component-compiler-thread.js"),
);
