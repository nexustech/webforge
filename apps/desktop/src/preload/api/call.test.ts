import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { appEvents } from "../../shared/ipc/app.js";
import {
  createCall,
  createListen,
  createSubscribe,
  type Listening,
  logDroppedEvent,
} from "./call.js";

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

describe("createListen (#1986)", () => {
  /** A Subscribe that keeps its listeners, a way to send them a message, and what was dropped. */
  function listening() {
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const dropped = vi.fn();
    const listen = createListen((channel, listener) => {
      listeners.set(channel, listener);
      return () => listeners.delete(channel);
    }, dropped);
    const emit = (channel: string, ...args: unknown[]) => listeners.get(channel)?.(...args);
    return { listen, emit, dropped, listeners };
  }

  it("calls the listener with a message's arguments once they match the event's schema", () => {
    const { listen, emit, dropped } = listening();
    const listener = vi.fn();

    listen(appEvents.sitePicture, listener);
    emit("app:site-picture", 7, "draw");

    expect(listener).toHaveBeenCalledExactlyOnceWith(7, "draw");
    expect(dropped).not.toHaveBeenCalled();
  });

  it("drops a message that fails its schema, and says which channel, never what it carried", () => {
    const { listen, emit, dropped } = listening();
    const listener = vi.fn();

    listen(appEvents.sitePicture, listener);
    emit("app:site-picture", 7, "/home/sam/secret");

    expect(listener).not.toHaveBeenCalled();
    expect(dropped.mock.calls).toEqual([["app:site-picture"]]);
  });

  it("stops listening with the function it returns", () => {
    const { listen, listeners } = listening();
    const stop = listen(appEvents.flushRequest, vi.fn());

    stop();

    expect(listeners.has("app:flush")).toBe(false);
  });

  it("types the listener by the event's schema: a wrong one fails to compile", () => {
    const { listen } = listening();
    // @ts-expect-error: app:flush's request id is a number.
    listen(appEvents.flushRequest, (id: string) => id);
    listen(appEvents.flushRequest, (id) => expectTypeOf(id).toEqualTypeOf<number>());
  });
});

describe("logDroppedEvent (#1986)", () => {
  it("logs the event's channel through the failure log, as code only", async () => {
    const invoke = vi.fn(async () => null);

    logDroppedEvent(createCall(invoke))("app:flush");

    await vi.waitFor(() => expect(invoke).toHaveBeenCalled());
    expect(invoke.mock.calls).toEqual([["app:log-failure", "ipc.event", "dropped app:flush"]]);
  });

  it("doesn't throw when the log can't be reached", async () => {
    const invoke = vi.fn(async () => {
      throw new Error("main has gone");
    });

    expect(() => logDroppedEvent(createCall(invoke))("app:flush")).not.toThrow();
    await vi.waitFor(() => expect(invoke).toHaveBeenCalled());
  });
});
