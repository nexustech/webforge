import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { projectInternalChannels } from "../shared/ipc/project.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { type ClosableWindow, createFlushOnClose } from "./flush-on-close.js";
import { UNWATCHED_CLOSE_STEPS } from "./flush-on-close.test-helper.js";
import { IPC_FAILED } from "./ipc.js";

/** A fake `BrowserWindow` for the close flow: its listeners, by event, and what it was sent. */
function fakeWindow(crashed = false) {
  const listeners = new Map<string, (...args: never[]) => void>();
  const sent: unknown[][] = [];
  const emit = (event: string, ...args: unknown[]) =>
    (listeners.get(event) as ((...given: unknown[]) => void) | undefined)?.(...args);
  const window: ClosableWindow & { close: ReturnType<typeof vi.fn> } = {
    on: (event: string, listener: (...args: never[]) => void) => {
      listeners.set(event, listener);
    },
    close: vi.fn(() => {
      // A real close emits "close" again.
      emit("close", { preventDefault: () => undefined });
    }),
    isDestroyed: () => false,
    webContents: {
      send: (...args: unknown[]) => sent.push(args),
      isCrashed: () => crashed,
      on: (_event, listener) => {
        listeners.set("before-input-event", listener as (...args: never[]) => void);
      },
    },
  };
  /** Windows asks to end the session (`query-session-end`), for `reasons`. */
  const sessionEnds = (reasons: readonly string[] = ["shutdown"]) => {
    const event = { preventDefault: vi.fn(), reasons };
    emit("query-session-end", event);
    return event;
  };
  return { window, sent, emit, sessionEnds };
}

function setUp(beforeClose: () => Promise<void> = async () => undefined, crashed = false) {
  const fake = fakeIpc();
  const onClosed = vi.fn();
  const flushOnClose = createFlushOnClose({ timeoutMs: 5_000, onClosed, beforeClose });
  flushOnClose.register(fake.ipc, trustedSender);
  const { window, sent, emit, sessionEnds } = fakeWindow(crashed);
  flushOnClose.install(window);
  const userCloses = () => {
    const event = { preventDefault: vi.fn() };
    emit("close", event);
    return event;
  };
  // The window's answer that it has saved, from the app's page (#1981).
  const answer = (id: number) => fake.invoke(projectInternalChannels.flushed, id);
  const press = (input: Record<string, unknown>) => {
    const event = { preventDefault: vi.fn() };
    emit("before-input-event", event, {
      type: "keyDown",
      control: false,
      meta: false,
      alt: false,
      shift: false,
      ...input,
    });
    return event;
  };
  return { window, sent, userCloses, answer, fake, onClosed, press, sessionEnds, flushOnClose };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createFlushOnClose", () => {
  it("holds the first close back, asks the renderer to save and closes once it has", async () => {
    const { window, sent, userCloses, answer, onClosed } = setUp();

    const event = userCloses();
    expect(event.preventDefault).toHaveBeenCalled();
    expect(sent).toEqual([["app:flush", 1]]);
    expect(window.close).not.toHaveBeenCalled();

    await answer(1);
    await vi.advanceTimersByTimeAsync(0);

    expect(window.close).toHaveBeenCalledTimes(1);
    expect(onClosed).toHaveBeenCalledTimes(1);
  });

  it("runs the before-close step after the save, and closes even if it fails", async () => {
    const beforeClose = vi.fn(async () => {
      throw new Error("capture failed");
    });
    const { window, userCloses, answer } = setUp(beforeClose);

    userCloses();
    expect(beforeClose).not.toHaveBeenCalled();
    await answer(1);
    await vi.advanceTimersByTimeAsync(0);

    expect(beforeClose).toHaveBeenCalledTimes(1);
    expect(window.close).toHaveBeenCalledTimes(1);
  });

  it("closes anyway when the renderer doesn't answer within 5 s", async () => {
    const { window, userCloses } = setUp();

    userCloses();
    await vi.advanceTimersByTimeAsync(4_999);
    expect(window.close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(window.close).toHaveBeenCalledTimes(1);
  });

  it("closes a crashed renderer's window at once, without asking it to save (#121)", async () => {
    const beforeClose = vi.fn(async () => undefined);
    const { window, sent, userCloses, onClosed } = setUp(beforeClose, true);

    userCloses();
    await vi.advanceTimersByTimeAsync(0);

    expect(sent).toEqual([]);
    expect(beforeClose).toHaveBeenCalledTimes(1);
    expect(window.close).toHaveBeenCalledTimes(1);
    expect(onClosed).toHaveBeenCalledTimes(1);
  });

  it("ignores answers for other requests and from other frames", async () => {
    const { window, userCloses, answer, fake } = setUp();
    userCloses();

    await answer(2);
    await expect(
      fake.invokeFrom("https://example.com/", projectInternalChannels.flushed, 1),
    ).rejects.toThrow(IPC_FAILED);
    // A request the contract refuses, sent as it is.
    await expect(fake.invokeRaw(projectInternalChannels.flushed, "1")).rejects.toThrow(IPC_FAILED);
    await vi.advanceTimersByTimeAsync(0);

    expect(window.close).not.toHaveBeenCalled();
  });

  it("asks the renderer to save on Ctrl+S and Cmd+S, even from inside the canvas", () => {
    const { sent, press } = setUp();

    expect(press({ key: "s", control: true }).preventDefault).toHaveBeenCalled();
    press({ key: "S", meta: true });
    press({ key: "s" });
    press({ key: "s", control: true, shift: true });
    press({ key: "s", control: true, alt: true });
    press({ key: "s", control: true, type: "keyUp" });
    press({ key: "a", control: true });

    expect(sent).toEqual([
      ["app:flush", 1],
      ["app:flush", 2],
    ]);
  });
});

describe("createFlushOnClose when Windows ends the session (#2432)", () => {
  it("holds the end back, saves, then closes the window, which quits", async () => {
    const beforeClose = vi.fn(async () => undefined);
    const { window, sent, sessionEnds, answer, onClosed } = setUp(beforeClose);

    expect(sessionEnds().preventDefault).toHaveBeenCalled();
    expect(sent).toEqual([["app:flush", 1]]);
    expect(window.close).not.toHaveBeenCalled();

    await answer(1);
    await vi.advanceTimersByTimeAsync(0);

    expect(window.close).toHaveBeenCalledTimes(1);
    expect(onClosed).toHaveBeenCalledTimes(1);
    // No Recent picture while Windows waits.
    expect(beforeClose).not.toHaveBeenCalled();
    // One save: the close that follows finds it done.
    expect(sent).toHaveLength(1);
  });

  it("holds the end back no longer than the save's 5 s, then closes whatever the save's state", async () => {
    const { window, sessionEnds } = setUp();

    sessionEnds();
    await vi.advanceTimersByTimeAsync(4_999);
    expect(window.close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(window.close).toHaveBeenCalledTimes(1);
  });

  it("starts the save, without holding back, an end Windows won't wait for", () => {
    const { sent, sessionEnds } = setUp();

    expect(sessionEnds(["critical", "shutdown"]).preventDefault).not.toHaveBeenCalled();
    expect(sent).toEqual([["app:flush", 1]]);
  });

  it("saves each open window before the end, every one asked once", async () => {
    const fake = fakeIpc();
    const onClosed = vi.fn();
    const flushOnClose = createFlushOnClose({
      ...UNWATCHED_CLOSE_STEPS,
      timeoutMs: 5_000,
      onClosed,
    });
    flushOnClose.register(fake.ipc, trustedSender);
    const first = fakeWindow();
    const second = fakeWindow();
    flushOnClose.install(first.window);
    flushOnClose.install(second.window);

    // Windows asks every top-level window.
    first.sessionEnds();
    second.sessionEnds();
    expect(first.sent).toEqual([["app:flush", 1]]);
    expect(second.sent).toEqual([["app:flush", 2]]);

    await fake.invoke(projectInternalChannels.flushed, 1);
    await fake.invoke(projectInternalChannels.flushed, 2);
    await vi.advanceTimersByTimeAsync(0);
    expect(first.window.close).toHaveBeenCalledTimes(1);
    expect(second.window.close).toHaveBeenCalledTimes(1);
  });

  it("keeps a close that comes during the end's save waiting for it, with no second save", async () => {
    const { window, sent, sessionEnds, userCloses, answer } = setUp();

    sessionEnds();
    expect(userCloses().preventDefault).toHaveBeenCalled();
    expect(sent).toHaveLength(1);

    await answer(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(window.close).toHaveBeenCalledTimes(1);
  });

  it("closes the window, and lets a later close through, when asking the renderer fails", async () => {
    const { window, sessionEnds, userCloses } = setUp();
    // Sending to a renderer that has gone throws, and the save is then rejected.
    window.webContents.send = () => {
      throw new Error("Render frame was disposed");
    };

    sessionEnds();
    await vi.advanceTimersByTimeAsync(0);

    expect(window.close).toHaveBeenCalledTimes(1);
    expect(userCloses().preventDefault).not.toHaveBeenCalled();
  });

  it("doesn't save again for an end that comes after the window's close has saved", async () => {
    const { sent, sessionEnds, userCloses, answer } = setUp();

    userCloses();
    await answer(1);
    await vi.advanceTimersByTimeAsync(0);
    sessionEnds();

    expect(sent).toHaveLength(1);
  });
});
