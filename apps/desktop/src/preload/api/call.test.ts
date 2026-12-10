import { describe, expect, it, vi } from "vitest";
import { createSubscribe, type Listening } from "./call.js";

/** An `ipcRenderer` that keeps its listeners, and a way to send one of them a message. */
function ipcRenderer() {
  const listeners = new Map<string, (event: unknown, ...args: unknown[]) => void>();
  const renderer: Listening = {
    on: (channel, listener) => listeners.set(channel, listener),
    removeListener: vi.fn((channel: string) => listeners.delete(channel)),
  };
  const emit = (channel: string, ...args: unknown[]) =>
    listeners.get(channel)?.({ sender: "the IpcRendererEvent" }, ...args);
  return { renderer, listeners, emit };
}

describe("createSubscribe (#1986)", () => {
  it("passes a message's arguments on, never the IpcRendererEvent and its sender", () => {
    const { renderer, emit } = ipcRenderer();
    const listener = vi.fn();

    createSubscribe(renderer)("app:flush", listener);
    emit("app:flush", 3);

    expect(listener).toHaveBeenCalledExactlyOnceWith(3);
  });

  it("stops listening with the listener it started with", () => {
    const { renderer, listeners } = ipcRenderer();
    const stop = createSubscribe(renderer)("app:flush", vi.fn());
    const forward = listeners.get("app:flush");

    stop();

    expect(renderer.removeListener).toHaveBeenCalledExactlyOnceWith("app:flush", forward);
    expect(listeners.has("app:flush")).toBe(false);
  });
});
