import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { projectInternalChannels } from "../shared/ipc/project.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { type ClosableWindow, createFlushOnClose } from "./flush-on-close.js";
import { IPC_FAILED } from "./ipc.js";

function setUp(beforeClose?: () => Promise<void>, crashed = false) {
  const fake = fakeIpc();
  const onClosed = vi.fn();
  const flushOnClose = createFlushOnClose({
    timeoutMs: 5_000,
    onClosed,
    ...(beforeClose === undefined ? {} : { beforeClose }),
  });
  flushOnClose.register(fake.ipc, trustedSender);
  let closeListener: ((event: { preventDefault(): void }) => void) | undefined;
  let inputListener:
    | ((event: { preventDefault(): void }, input: Record<string, unknown>) => void)
    | undefined;
  const sent: unknown[][] = [];
  const window: ClosableWindow & { close: ReturnType<typeof vi.fn> } = {
    on: (_event, listener) => {
      closeListener = listener;
    },
    close: vi.fn(() => {
      // A real close emits "close" again.
      closeListener?.({ preventDefault: () => undefined });
    }),
    isDestroyed: () => false,
    webContents: {
      send: (...args: unknown[]) => sent.push(args),
      isCrashed: () => crashed,
      on: (_event, listener) => {
        inputListener = listener as typeof inputListener;
      },
    },
  };
  flushOnClose.install(window);
  const userCloses = () => {
    const event = { preventDefault: vi.fn() };
    closeListener?.(event);
    return event;
  };
  // The window's answer that it has saved, from the app's page (#1981).
  const answer = (id: number) => fake.invoke(projectInternalChannels.flushed, id);
  const press = (input: Record<string, unknown>) => {
    const event = { preventDefault: vi.fn() };
    inputListener?.(event, {
      type: "keyDown",
      control: false,
      meta: false,
      alt: false,
      shift: false,
      ...input,
    });
    return event;
  };
  return { window, sent, userCloses, answer, fake, onClosed, press };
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
