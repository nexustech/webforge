import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { z } from "zod";
import { appEvents } from "../../shared/ipc/app.js";
import type { IpcChannels } from "../../shared/ipc-api.js";
import {
  callsOf,
  createCallEntry,
  createListen,
  createSubscribe,
  type Listening,
  logDroppedEvent,
} from "./call.js";
import { fakeSubscribe } from "./call.test-helper.js";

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
    const { subscribe, listeners, emit } = fakeSubscribe();
    const dropped = vi.fn();
    return { listen: createListen(subscribe, dropped), emit, dropped, listeners };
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

    logDroppedEvent(createCallEntry(invoke))("app:flush");

    await vi.waitFor(() => expect(invoke).toHaveBeenCalled());
    expect(invoke.mock.calls).toEqual([["app:log-failure", "ipc.event", "dropped app:flush"]]);
  });

  it("logs each channel's drops once a minute, so a flood on one hides no other (#2314)", async () => {
    const invoke = vi.fn(async () => null);
    let time = 0;
    const dropped = logDroppedEvent(createCallEntry(invoke), () => time);
    const logged = () => invoke.mock.calls.map((args: unknown[]) => args[2]);

    for (let n = 0; n < 50; n += 1) dropped("app:flush");
    dropped("site:changed");
    await vi.waitFor(() => expect(invoke).toHaveBeenCalled());
    expect(logged()).toEqual(["dropped app:flush", "dropped site:changed"]);

    time = 59_999;
    dropped("app:flush");
    time = 60_000;
    dropped("app:flush");
    await vi.waitFor(() => expect(invoke.mock.calls.length).toBeGreaterThan(2));
    expect(logged()).toEqual(["dropped app:flush", "dropped site:changed", "dropped app:flush"]);
  });

  it("doesn't throw when the log can't be reached", async () => {
    const invoke = vi.fn(async () => {
      throw new Error("main has gone");
    });

    expect(() => logDroppedEvent(createCallEntry(invoke))("app:flush")).not.toThrow();
    await vi.waitFor(() => expect(invoke).toHaveBeenCalled());
  });
});

/** A domain of the tests' own (#1987): one call that answers, and one that answers `null`. */
const testChannels = {
  echo: { channel: "test:echo", request: z.tuple([z.string()]), response: z.string() },
  forget: { channel: "test:forget", request: z.tuple([]), response: z.null() },
} as const satisfies IpcChannels;

describe("callsOf (#1987)", () => {
  it("gives each call a method that sends its channel with the arguments and answers as checked", async () => {
    const invoke = vi.fn(async (channel: string) => (channel === "test:echo" ? "hi!" : null));
    const api = callsOf(createCallEntry(invoke), testChannels);

    await expect(api.echo("hi")).resolves.toBe("hi!");
    await expect(api.forget()).resolves.toBeNull();
    expect(invoke.mock.calls).toEqual([["test:echo", "hi"], ["test:forget"]]);
  });

  it("leaves an optional argument left out out of the request, as the schema's tuple takes it", async () => {
    const named = {
      name: {
        channel: "test:name",
        request: z.tuple([z.string(), z.string().optional()]),
        response: z.null(),
      },
    } as const satisfies IpcChannels;
    const invoke = vi.fn(async () => null);
    const api = callsOf(createCallEntry(invoke), named);

    // As a caller passes an optional value it may not have (netlify's createSite, its name).
    const unnamed: string | undefined = undefined;
    await api.name("site", unnamed);
    await api.name("site", "Bakery");

    expect(invoke.mock.calls).toEqual([
      ["test:name", "site"],
      ["test:name", "site", "Bakery"],
    ]);
  });

  it("rejects an answer its entry's schema refuses, rather than handing it on", async () => {
    const api = callsOf(
      createCallEntry(async () => 42),
      testChannels,
    );

    await expect(api.echo("hi")).rejects.toThrow();
  });

  it("types each method by its entry", () => {
    const api = callsOf(
      createCallEntry(async () => null),
      testChannels,
    );

    expectTypeOf(api.echo).parameters.toEqualTypeOf<[string]>();
    expectTypeOf(api.echo).returns.resolves.toEqualTypeOf<string>();
    expectTypeOf(api.forget).returns.resolves.toEqualTypeOf<null>();
  });
});
