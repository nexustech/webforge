import { afterEach, describe, expect, it, vi } from "vitest";
import { AppLifecycle, closeThenExit, handleQuitting, type QuittingDeps } from "./app-lifecycle.js";

/** A window that records how it was brought forward. */
function fakeWindow(minimized = false) {
  const calls: string[] = [];
  return {
    calls,
    isMinimized: () => minimized,
    restore: () => calls.push("restore"),
    show: () => calls.push("show"),
    focus: () => calls.push("focus"),
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("AppLifecycle", () => {
  it("gives the app's one window, and none when it has none", () => {
    const window = fakeWindow();
    const windows: ReturnType<typeof fakeWindow>[] = [];
    const lifecycle = new AppLifecycle(() => windows);

    expect(lifecycle.mainWindow()).toBeUndefined();
    expect(lifecycle.focusMainWindow()).toBeUndefined();
    windows.push(window);
    expect(lifecycle.mainWindow()).toBe(window);
  });

  it("brings the window forward, restoring it if it was minimised", () => {
    const shown = fakeWindow();
    const minimised = fakeWindow(true);

    new AppLifecycle(() => [shown]).focusMainWindow();
    new AppLifecycle(() => [minimised]).focusMainWindow();

    expect(shown.calls).toEqual(["show", "focus"]);
    expect(minimised.calls).toEqual(["restore", "show", "focus"]);
  });

  it("starts with nothing quitting, handed over or read", () => {
    const lifecycle = new AppLifecycle(() => []);

    expect(lifecycle).toMatchObject({ quitting: false, exiting: false });
    expect(lifecycle.projectFromFinder).toBeUndefined();
    expect(lifecycle.preferences).toBeUndefined();
    expect(lifecycle.flushOnClose).toBeUndefined();
  });
});

describe("closeThenExit", () => {
  it("closes the site, then releases the lock, then exits", async () => {
    const order: string[] = [];

    await closeThenExit({
      close: async () => {
        order.push("close");
      },
      releaseLock: () => order.push("release"),
      exit: (code) => order.push(`exit ${code}`),
    });

    expect(order).toEqual(["close", "release", "exit 0"]);
  });

  it("exits even when closing fails, logging it by its code", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const exit = vi.fn();

    await closeThenExit({
      close: async () => {
        throw Object.assign(new Error("EBUSY: C:\\Sites\\Bakery.wforge"), { code: "EBUSY" });
      },
      releaseLock: () => undefined,
      exit,
    });

    expect(exit).toHaveBeenCalledWith(0);
    expect(error).toHaveBeenCalledWith("Webforge could not close the site (code=Error EBUSY)");
  });

  it("waits for every feature's last work once the site has closed, then exits (A12)", async () => {
    const order: string[] = [];
    let finishThemes: () => void = () => undefined;

    const exiting = closeThenExit({
      close: async () => {
        order.push("close");
      },
      features: [
        {
          quit: () =>
            new Promise<void>((resolve) => {
              order.push("themes");
              finishThemes = resolve;
            }),
        },
        {},
        {
          quit: async () => {
            order.push("recent");
          },
        },
      ],
      releaseLock: () => order.push("release"),
      exit: (code) => order.push(`exit ${code}`),
    });
    await vi.waitFor(() => expect(order).toEqual(["close", "themes", "recent"]));
    await Promise.resolve();
    expect(order).not.toContain("release");

    finishThemes();
    await exiting;

    expect(order).toEqual(["close", "themes", "recent", "release", "exit 0"]);
  });

  it("lets the features finish when the site fails to close, and exits when one of them fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const quit = vi.fn(async () => undefined);
    const exit = vi.fn();

    await closeThenExit({
      close: async () => {
        throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
      },
      features: [
        {
          quit: async () => {
            throw Object.assign(new Error("EPERM: C:UsersSam"), { code: "EPERM" });
          },
        },
        { quit },
      ],
      releaseLock: () => undefined,
      exit,
    });

    expect(quit).toHaveBeenCalledOnce();
    expect(exit).toHaveBeenCalledWith(0);
    expect(error).toHaveBeenCalledWith(
      "Webforge could not finish a feature's work before quitting (code=Error EPERM)",
    );
  });

  it("installs an update only once every feature has finished, then exits (0.5a)", async () => {
    const order: string[] = [];
    let finishThemes: () => void = () => undefined;

    const exiting = closeThenExit({
      close: async () => {
        order.push("close");
      },
      features: [
        {
          quit: () =>
            new Promise<void>((resolve) => {
              order.push("themes");
              finishThemes = resolve;
            }),
        },
      ],
      install: () => order.push("install"),
      releaseLock: () => order.push("release"),
      exit: (code) => order.push(`exit ${code}`),
    });
    await vi.waitFor(() => expect(order).toEqual(["close", "themes"]));
    await Promise.resolve();
    expect(order).not.toContain("install");

    finishThemes();
    await exiting;
    expect(order).toEqual(["close", "themes", "install", "release", "exit 0"]);
  });

  it("installs no update when the site fails to close, and exits when installing fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const install = vi.fn();
    const exit = vi.fn();

    await closeThenExit({
      close: async () => {
        throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
      },
      install,
      releaseLock: () => undefined,
      exit,
    });
    expect(install).not.toHaveBeenCalled();

    await closeThenExit({
      close: async () => undefined,
      install: () => {
        throw new Error("UpdateInstallFailed");
      },
      releaseLock: () => undefined,
      exit,
    });
    expect(exit).toHaveBeenCalledTimes(2);
  });

  it("installs no update when it exits after 10 s, the site not yet closed", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const install = vi.fn();
    const exit = vi.fn();
    let finishClose: () => void = () => undefined;

    const exiting = closeThenExit({
      close: () =>
        new Promise<void>((resolve) => {
          finishClose = resolve;
        }),
      install,
      releaseLock: () => undefined,
      exit,
    });
    await vi.advanceTimersByTimeAsync(10_000);
    await exiting;
    finishClose();
    await vi.advanceTimersByTimeAsync(0);

    expect(exit).toHaveBeenCalledWith(0);
    expect(install).not.toHaveBeenCalled();
  });

  it("exits after 10 s when closing never finishes", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const exit = vi.fn();

    const exiting = closeThenExit({
      close: () => new Promise(() => undefined),
      releaseLock: () => undefined,
      exit,
    });
    await vi.advanceTimersByTimeAsync(9_999);
    expect(exit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await exiting;

    expect(exit).toHaveBeenCalledWith(0);
  });
});

describe("handleQuitting (#2003)", () => {
  /** An app whose events the test fires, recording what quitting does in `order`. */
  function quitting(primaryInstance: boolean) {
    const order: string[] = [];
    const handlers = new Map<string, (event: { preventDefault(): void }) => void>();
    let exited: () => void = () => undefined;
    const exit = new Promise<void>((resolve) => {
      exited = resolve;
    });
    const step = (name: string) => async () => {
      order.push(name);
    };
    handleQuitting({
      app: {
        on: (event: string, handler: (event: { preventDefault(): void }) => void) => {
          handlers.set(event, handler);
        },
        quit: () => order.push("quit"),
        exit: (code?: number) => {
          order.push(`exit ${code}`);
          exited();
        },
        releaseSingleInstanceLock: () => order.push("release"),
        isPackaged: false,
      } as unknown as QuittingDeps["app"],
      lifecycle: new AppLifecycle(() => []),
      primaryInstance,
      elementClipboard: { forgetKept: () => order.push("forget copied images") },
      secretClipboard: { clearIfHeld: step("clear secret") },
      aiApps: { close: step("close AI apps' server") },
      session: { close: step("close site") },
      features: [{ quit: step("feature's last work") }],
      install: () => order.push("install update"),
    });
    const fire = (event: string) =>
      handlers.get(event)?.({ preventDefault: () => order.push(`held ${event}`) });
    return { order, fire, exit };
  }

  it("forgets copied images, clears the secret, closes AI apps' server, then the site, then the rest", async () => {
    const { order, fire, exit } = quitting(true);

    fire("will-quit");
    await exit;

    expect(order).toEqual([
      "held will-quit",
      "forget copied images",
      "clear secret",
      "close AI apps' server",
      "close site",
      "feature's last work",
      "install update",
      "release",
      "exit 0",
    ]);
  });

  it("forgets no copied images on a second launch's quit, nor releases a lock it hasn't", async () => {
    const { order, fire, exit } = quitting(false);

    fire("will-quit");
    await exit;

    expect(order).not.toContain("forget copied images");
    expect(order).not.toContain("release");
    expect(order.at(-1)).toBe("exit 0");
  });

  it("quits once, however often Electron says it will", async () => {
    const { order, fire, exit } = quitting(true);

    fire("will-quit");
    fire("will-quit");
    await exit;

    expect(order.filter((each) => each === "close site")).toHaveLength(1);
  });
});
