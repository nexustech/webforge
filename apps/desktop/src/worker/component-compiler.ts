import { fileURLToPath } from "node:url";
import { isMainThread, parentPort, Worker } from "node:worker_threads";
import { compileComponent } from "@webforge/pipeline/compile-component";
import { createJobDispatch } from "./job-dispatch.js";

// Entry of the component compiler (6.22, ADR 0028 point 1): a utility process that only compiles a
// site's own components, whose source may be hostile, so it can hang or fill its memory with
// nothing else in it. Electron takes no limit on a utility process's memory, so the compiling is
// done in one thread inside it, which does take one. Past it, V8 ends the thread or the whole
// process: the thread's end is made the process's too, so main hears of one thing, an exit. Main
// stops the process when a compile takes too long, or none has come for a while.

/** The most memory a compile's own objects can take: eight times what the longest usual one does. */
const MEMORY_MB = 256;

if (isMainThread) {
  const thread = new Worker(fileURLToPath(import.meta.url), {
    resourceLimits: { maxOldGenerationSizeMb: MEMORY_MB },
  });
  thread.on("message", (message) => process.parentPort.postMessage(message));
  // An error nothing caught, running out of memory included, comes before the thread's exit.
  thread.on("error", () => process.exit(1));
  thread.on("exit", () => process.exit(1));
  process.parentPort.on("message", (event) => thread.postMessage(event.data));
} else {
  const dispatch = createJobDispatch<"compile-component">(
    {
      "compile-component": ({ source }) => {
        const result = compileComponent(source);
        return result.status === "compiled"
          ? { type: "component-compiled", code: result.code }
          : { type: "component-refused", refusals: result.refusals };
      },
    },
    (message) => parentPort?.postMessage(message),
  );
  parentPort?.on("message", dispatch);
}
