import { isMainThread, Worker } from "node:worker_threads";

/**
 * The entry of a utility process that reads a component's source, which may be hostile, so it can
 * hang or fill its memory with nothing else in it (6.22, ADR 0028). Electron takes no limit on a
 * utility process's memory, so the work is done in one thread inside it, which does take one: this
 * same `script`, where `load` loads what does it. Past the limit, V8 ends the thread or the whole
 * process: the thread's end is made the process's too, so main hears of one thing, an exit. Main
 * stops the process when a source takes too long, or none has come for a while.
 */
export function runInThread(script: string, memoryMb: number, load: () => Promise<unknown>): void {
  if (!isMainThread) {
    // Loaded here alone: the process's own thread only passes messages on. Jobs sent meanwhile wait
    // for the listener.
    void load();
    return;
  }
  const thread = new Worker(script, { resourceLimits: { maxOldGenerationSizeMb: memoryMb } });
  thread.on("message", (message) => process.parentPort.postMessage(message));
  // An error nothing caught, running out of memory included, comes before the thread's exit.
  thread.on("error", () => process.exit(1));
  thread.on("exit", () => process.exit(1));
  process.parentPort.on("message", (event) => thread.postMessage(event.data));
}
