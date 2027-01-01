import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fakeWriterThread } from "./fake-writer-thread.test-helper.js";
import type { WriterThread } from "./storage-writer.js";
import { createWriterThreads } from "./writer-threads.js";

/** A thread that crashes at its first message, as one out of memory does. */
function crashingThread(): WriterThread {
  const { thread, emit } = fakeWriterThread();
  return { ...thread, postMessage: () => emit("exit", 7) };
}

describe("createWriterThreads (#2751)", () => {
  it("runs one script in every thread, and reports each kind's crash under its own name", async () => {
    const startStorageWriter = vi.fn((_script: string) => crashingThread());
    const reportThread = vi.fn();
    const { writer, siteReaders } = createWriterThreads(
      { dir: "out", startStorageWriter },
      { reportThread },
    );

    expect(await writer.ask("read-site-zip", { path: "a.zip" })).toEqual({ status: "failed" });
    expect(await siteReaders.withReader((reader) => reader.readZip("a.zip"))).toEqual({
      status: "failed",
      reason: "unknown",
    });

    const script = join("out", "storage-writer.js");
    expect(startStorageWriter.mock.calls).toEqual([[script], [script]]);
    expect(reportThread.mock.calls).toEqual([
      ["storage-writer", { exitCode: 7 }],
      ["site-reader", { exitCode: 7 }],
    ]);
  });
});
