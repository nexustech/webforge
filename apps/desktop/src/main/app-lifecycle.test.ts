import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppFeature } from "./app-feature.js";
import { AppLifecycle, closeThenExit, handleQuitting, type QuittingDeps } from "./app-lifecycle.js";
import { CLOSE_WAIT_MS } from "./project-session.js";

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

/** Features as quitting is given them, named by their place: "feature 1", "feature 2"… */
const named = (...features: Pick<AppFeature, "closing" | "quit">[]) =>
  features.map((feature, index) => ({ name: `feature ${index + 1}`, feature }));

/** A feature's work before the site closes that never ends, its start written in `order`. */
const hangs = (order: string[], name: string) => () => {
  order.push(name);
  return new Promise<void>(() => undefined);
};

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
      features: named(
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
      ),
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
      features: named(
        {
          quit: async () => {
            throw Object.assign(new Error("EPERM: C:UsersSam"), { code: "EPERM" });
          },
        },
        { quit },
      ),
      releaseLock: () => undefined,
      exit,
    });

    expect(quit).toHaveBeenCalledOnce();
    expect(exit).toHaveBeenCalledWith(0);
    expect(error).toHaveBeenCalledWith(
      "Webforge could not finish a feature's work before quitting (feature=feature 1, code=Error EPERM)",
    );
  });

  it("installs an update only once every feature has finished, then exits (0.5a)", async () => {
    const order: string[] = [];
    let finishThemes: () => void = () => undefined;

    const exiting = closeThenExit({
      close: async () => {
        order.push("close");
      },
      features: named({
        quit: () =>
          new Promise<void>((resolve) => {
            order.push("themes");
            finishThemes = resolve;
          }),
      }),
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

  it("runs each feature's work before the site closes, one after another in their order (#2003)", async () => {
    const order: string[] = [];
    let finishFirst: () => void = () => undefined;
    const first = new Promise<void>((resolve) => {
      finishFirst = resolve;
    });

    const exiting = closeThenExit({
      features: named(
        {
          closing: async () => {
            order.push("first begins");
            await first;
            order.push("first ends");
          },
        },
        { quit: async () => void order.push("last work") },
        { closing: async () => void order.push("second") },
      ),
      close: async () => void order.push("close site"),
      releaseLock: () => undefined,
      exit: () => order.push("exit"),
    });
    await Promise.resolve();
    expect(order).toEqual(["first begins"]);
    finishFirst();
    await exiting;

    expect(order).toEqual([
      "first begins",
      "first ends",
      "second",
      "close site",
      "last work",
      "exit",
    ]);
  });

  it("closes the site 2 s into a feature's work that never ends, logging it (#2003)", async () => {
    vi.useFakeTimers();
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const order: string[] = [];

    const exiting = closeThenExit({
      features: named(
        { closing: () => new Promise(() => undefined) },
        { closing: async () => void order.push("next feature") },
      ),
      close: async () => void order.push("close site"),
      install: () => order.push("install"),
      releaseLock: () => undefined,
      exit: () => order.push("exit"),
    });
    await vi.advanceTimersByTimeAsync(1_999);
    expect(order).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await exiting;

    expect(order).toEqual(["next feature", "close site", "install", "exit"]);
    expect(error.mock.calls.flat().join(" ")).toMatch(
      /Webforge closed the site before a feature had finished its work \(feature=\W?feature 1\W?\)/,
    );
  });

  it("gives the features' work before the site closes at most 3 s, starting no more (#2003)", async () => {
    vi.useFakeTimers();
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const order: string[] = [];

    const exiting = closeThenExit({
      features: named(
        { closing: hangs(order, "first") },
        { closing: hangs(order, "second") },
        { closing: hangs(order, "third") },
        { closing: hangs(order, "fourth") },
      ),
      close: async () => void order.push("close site"),
      releaseLock: () => undefined,
      exit: () => order.push("exit"),
    });
    await vi.advanceTimersByTimeAsync(2_999);
    expect(order).toEqual(["first", "second"]);
    await vi.advanceTimersByTimeAsync(1);
    await exiting;

    expect(order).toEqual(["first", "second", "close site", "exit"]);
    expect(error.mock.calls.flat().join(" ")).toMatch(
      /Webforge closed the site before the features had finished their work \(feature=\W?feature 2\W?\)/,
    );
  });

  it("closes the site and installs after hung features' 3 s, for a close waiting CLOSE_WAIT_MS (#2003)", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const order: string[] = [];

    const exiting = closeThenExit({
      features: named(
        { closing: hangs(order, "first") },
        { closing: hangs(order, "second") },
        { closing: hangs(order, "third") },
      ),
      // A close that waits as long as closing the site may for work on it (R13b).
      close: () =>
        new Promise<void>((resolve) => {
          setTimeout(() => {
            order.push("site closed");
            resolve();
          }, CLOSE_WAIT_MS);
        }),
      install: () => order.push("install"),
      releaseLock: () => undefined,
      exit: () => order.push("exit"),
    });
    await vi.advanceTimersByTimeAsync(3_000 + CLOSE_WAIT_MS);
    await exiting;

    expect(order).toEqual(["first", "second", "site closed", "install", "exit"]);
  });

  it("gives a slow close its 10 s after the features' 3 s, so the 3 s come before them (#2003)", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const order: string[] = [];

    const exiting = closeThenExit({
      features: named({ closing: hangs(order, "first") }, { closing: hangs(order, "second") }),
      // Closing takes 9 s: with the features' 3 s taken out of the 10 s, it would be cut off.
      close: () =>
        new Promise<void>((resolve) => {
          setTimeout(() => {
            order.push("site closed");
            resolve();
          }, 9_000);
        }),
      install: () => order.push("install"),
      releaseLock: () => undefined,
      exit: () => order.push("exit"),
    });
    await vi.advanceTimersByTimeAsync(12_000);
    await exiting;

    expect(order).toEqual(["first", "second", "site closed", "install", "exit"]);
  });

  it("exits 13 s after quitting at most: 3 s for the features' work, then 10 s for the site (#2003)", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const exit = vi.fn();

    const exiting = closeThenExit({
      features: named({ closing: hangs([], "first") }, { closing: hangs([], "second") }),
      close: () => new Promise(() => undefined),
      releaseLock: () => undefined,
      exit,
    });
    await vi.advanceTimersByTimeAsync(12_999);
    expect(exit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await exiting;

    expect(exit).toHaveBeenCalledWith(0);
  });

  it("closes the site after a feature's work before it fails, logging it (#2003)", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const order: string[] = [];

    await closeThenExit({
      features: named(
        {
          closing: async () => {
            throw new Error("the server wouldn't stop");
          },
        },
        { closing: async () => void order.push("next feature") },
      ),
      close: async () => void order.push("close site"),
      releaseLock: () => undefined,
      exit: () => order.push("exit"),
    });

    expect(order).toEqual(["next feature", "close site", "exit"]);
    expect(error.mock.calls.flat().join(" ")).toMatch(
      /Webforge could not finish a feature's work before closing the site \(feature=\W?feature 1\W?, code=/,
    );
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
    const lifecycle = new AppLifecycle(() => []);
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
        // Only what quitting calls: Electron's `App` has far more, which nothing here reaches.
      } as unknown as QuittingDeps["app"],
      lifecycle,
      primaryInstance,
      session: { close: step("close site") },
      // As the app lists them: the clipboards, then AI apps' server (#2003).
      features: named(
        { closing: step("forget copied images") },
        { closing: step("clear secret"), quit: step("feature's last work") },
        { closing: step("close AI apps' server") },
      ),
      install: () => order.push("install update"),
    });
    const fire = (event: string) =>
      handlers.get(event)?.({ preventDefault: () => order.push(`held ${event}`) });
    return { order, fire, exit, lifecycle };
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

  it("releases no lock on a second launch's quit, which it hasn't", async () => {
    const { order, fire, exit } = quitting(false);

    fire("will-quit");
    await exit;

    expect(order).not.toContain("release");
    expect(order.at(-1)).toBe("exit 0");
  });

  it("closes nothing and installs no update once the person has kept working (#3018)", async () => {
    const { order, fire, exit, lifecycle } = quitting(true);

    // The window holds its close back, so Electron never says it will quit.
    fire("before-quit");
    expect(lifecycle.quitting).toBe(true);
    lifecycle.keepRunning();
    expect(lifecycle.quitting).toBe(false);
    expect(order).toEqual([]);

    // The next quit goes through, and installs it once.
    fire("before-quit");
    expect(lifecycle.quitting).toBe(true);
    fire("will-quit");
    await exit;
    expect(order.filter((step) => step === "install update")).toHaveLength(1);
  });

  it("quits once, however often Electron says it will", async () => {
    const { order, fire, exit } = quitting(true);

    fire("will-quit");
    fire("will-quit");
    await exit;

    expect(order.filter((each) => each === "close site")).toHaveLength(1);
  });
});
