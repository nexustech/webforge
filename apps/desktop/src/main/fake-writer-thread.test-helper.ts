import { vi } from "vitest";
import type { WriterThread } from "./storage-writer.js";

/** A thread that answers only when the test says, recording what it was sent. */
export function fakeWriterThread() {
  const listeners = new Map<string, (value: unknown) => void>();
  const sent: { message: unknown; transfer: readonly ArrayBuffer[] | undefined }[] = [];
  const terminate = vi.fn(async () => {
    listeners.get("exit")?.(1);
    return 1;
  });
  const thread: WriterThread = {
    postMessage: (message, transfer) => {
      sent.push({ message, transfer });
    },
    on: (event: string, listener: (value: never) => void) => {
      listeners.set(event, listener as (value: unknown) => void);
      return thread;
    },
    terminate,
  };
  return {
    thread,
    terminate,
    sent,
    emit: (event: string, value: unknown) => listeners.get(event)?.(value),
  };
}
