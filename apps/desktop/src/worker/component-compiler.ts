import { fileURLToPath } from "node:url";
import { isMainThread, Worker } from "node:worker_threads";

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
  // Loaded here alone: the process's own thread only passes messages on. Jobs sent meanwhile wait
  // for the listener.
  void import("./component-compiler-thread.js");
}
