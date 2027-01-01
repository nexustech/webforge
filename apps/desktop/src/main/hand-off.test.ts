import { describe, expect, it, vi } from "vitest";
import type { ProjectResult } from "../shared/ipc-contract.js";
import { createHandOff, type HandOffOptions, handOffWindow } from "./hand-off.js";
import { createOpenQueue } from "./open-queue.js";
import type { PreferencesStore } from "./preferences.js";
import type { LeaveAnswer } from "./site/site-switch.js";

const project = {
  name: "Florist",
  fileName: "Florist.wforge",
  formatVersion: 1,
  syncService: null,
  sessionId: "9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d",
};
const opened: ProjectResult = { status: "opened", project };

function setup(overrides: Partial<HandOffOptions> = {}) {
  const calls: string[] = [];
  const options = {
    currentPath: vi.fn((): string | undefined => "/sites/Bakery.wforge"),
    leaveSite: vi.fn(async (): Promise<LeaveAnswer> => {
      calls.push("leave");
      return "go";
    }),
    open: vi.fn(async (path: string) => {
      calls.push(`open ${path}`);
      return opened;
    }),
    focus: vi.fn(() => {
      calls.push("focus");
    }),
    show: vi.fn((reload: boolean) => {
      calls.push(reload ? "reload" : "show");
    }),
    failed: vi.fn(async ({ reason }: { reason: string }) => {
      calls.push(`failed ${reason}`);
      return false;
    }),
    chooseSite: vi.fn(async (): Promise<string | undefined> => "/sites/Other.wforge"),
    queue: createOpenQueue(),
    ...overrides,
  };
  return { handOff: createHandOff(options), options, calls };
}

describe("createHandOff", () => {
  it("focuses the window, saves the open site, then opens the new one in its place", async () => {
    const { handOff, calls } = setup();

    await handOff.open("/sites/Florist.wforge");

    expect(calls).toEqual(["focus", "leave", "open /sites/Florist.wforge", "reload"]);
  });

  it("hands on what the save of the open site answered, to save it again before a restore (#3164)", async () => {
    const { handOff, options } = setup({ leaveSite: async () => "left-unsaved" });
    await handOff.open("/sites/Florist.wforge");
    expect(options.open).toHaveBeenCalledWith("/sites/Florist.wforge", "left-unsaved");
  });

  it("only shows the window for a launch without a site, or for the site already open", async () => {
    const { handOff, calls } = setup();

    await handOff.open(undefined);
    await handOff.open("/sites/Bakery.wforge");

    expect(calls).toEqual(["show", "show"]);
  });

  it("opens a site when none is open", async () => {
    const { handOff, calls } = setup({ currentPath: () => undefined });

    await handOff.open("/sites/Florist.wforge");

    expect(calls).toEqual(["focus", "leave", "open /sites/Florist.wforge", "reload"]);
  });

  it("says why a site didn't open and keeps the window as it is", async () => {
    const { handOff, calls } = setup({
      open: async () => ({ status: "failed", reason: "newer-format" }),
    });

    await handOff.open("/sites/Florist.wforge");

    expect(calls).toEqual(["focus", "leave", "failed newer-format"]);
  });

  it("does nothing more when the user cancels the recovery of a damaged site", async () => {
    const { handOff, calls } = setup({ open: async () => ({ status: "canceled" }) });

    await handOff.open("/sites/Florist.wforge");

    expect(calls).toEqual(["focus", "leave"]);
  });

  it("leaves the open site, in front, when its changes aren't saved and the person keeps working (#3018)", async () => {
    const { handOff, calls, options } = setup({ leaveSite: async () => "stay" });

    await handOff.open("/sites/Florist.wforge");

    expect(calls).toEqual(["focus"]);
    expect(options.open).not.toHaveBeenCalled();
  });

  it("runs hand-offs one at a time, and a failed one doesn't block the next", async () => {
    let release: () => void = () => undefined;
    const saved = new Promise<LeaveAnswer>((resolve) => {
      release = () => resolve("go");
    });
    const leaveSite = vi
      .fn<() => Promise<LeaveAnswer>>()
      .mockImplementationOnce(() => saved.then(() => Promise.reject(new Error("no window"))))
      .mockResolvedValue("go");
    const { handOff, options } = setup({ leaveSite });

    const first = handOff.open("/sites/One.wforge");
    const second = handOff.open("/sites/Two.wforge");
    await Promise.resolve();
    expect(leaveSite).toHaveBeenCalledTimes(1);
    release();
    await Promise.all([first, second]);

    expect(options.open).toHaveBeenCalledTimes(1);
    expect(options.open).toHaveBeenCalledWith("/sites/Two.wforge", "go");
  });

  it("opens the first and the last of several hand-offs during one open, never those between (#1778)", async () => {
    let release: () => void = () => undefined;
    const saved = new Promise<LeaveAnswer>((resolve) => {
      release = () => resolve("go");
    });
    const leaveSite = vi
      .fn<() => Promise<LeaveAnswer>>()
      .mockImplementationOnce(() => saved)
      .mockResolvedValue("go");
    const open = vi.fn(async (_path: string): Promise<ProjectResult> => opened);
    const { handOff } = setup({ leaveSite, open });

    const all = ["One", "Two", "Three", "Four"].map((site) =>
      handOff.open(`/sites/${site}.wforge`),
    );
    release();
    await Promise.all(all);

    expect(open.mock.calls.map(([path]) => path)).toEqual([
      "/sites/One.wforge",
      "/sites/Four.wforge",
    ]);
  });

  it("says why a site didn't open outside the queue, so the next switch needn't wait for the person (#1778)", async () => {
    let answer: (another: boolean) => void = () => undefined;
    const failed = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          answer = resolve;
        }),
    );
    const queue = createOpenQueue();
    const { handOff } = setup({
      queue,
      failed,
      open: async () => ({ status: "failed", reason: "corrupt" }),
    });

    const handedOver = handOff.open("/sites/Damaged.wforge");
    await vi.waitFor(() => expect(failed).toHaveBeenCalledOnce());
    // The message is still up, and another switch runs at once.
    expect(
      await queue.run(
        async () => "opened",
        () => "superseded",
      ),
    ).toBe("opened");
    answer(false);
    await handedOver;
  });
});

describe("createHandOff after a site that can't open (#1733)", () => {
  const missing: ProjectResult = { status: "failed", reason: "not-found" };

  it("hands over another file when the person chooses one, after the failed one", async () => {
    const { handOff, options, calls } = setup({
      open: vi.fn(async (path: string) => {
        calls.push(`open ${path}`);
        return path.endsWith("Gone.wforge") ? missing : opened;
      }),
      failed: vi.fn(async ({ reason }: { reason: string }) => {
        calls.push(`failed ${reason}`);
        return true;
      }),
    });

    await handOff.open("/sites/Gone.wforge");
    await vi.waitFor(() => expect(calls).toContain("open /sites/Other.wforge"));

    expect(options.chooseSite).toHaveBeenCalledOnce();
    expect(calls.slice(-2)).toEqual(["open /sites/Other.wforge", "reload"]);
  });

  it("says nothing more when the person declined a damaged site's backups", async () => {
    const { handOff, options, calls } = setup({
      open: vi.fn(async () => ({ status: "canceled" }) as const),
    });

    await handOff.open("/sites/Damaged.wforge");

    expect(options.failed).not.toHaveBeenCalled();
    expect(calls).toEqual(["focus", "leave"]);
  });

  it("chooses nothing when the person closes the message, and opens nothing when canceled", async () => {
    const closed = setup({ open: vi.fn(async () => missing) });
    await closed.handOff.open("/sites/Gone.wforge");
    expect(closed.options.chooseSite).not.toHaveBeenCalled();

    const canceled = setup({
      open: vi.fn(async () => missing),
      failed: vi.fn(async () => true),
      chooseSite: vi.fn(async () => undefined),
    });
    await canceled.handOff.open("/sites/Gone.wforge");
    await vi.waitFor(() => expect(canceled.options.chooseSite).toHaveBeenCalledOnce());
    expect(canceled.options.open).toHaveBeenCalledOnce();
  });

  it("says why a site handed over at launch didn't open once the window shows, never before", () => {
    const { handOff, options } = setup();
    const listeners = new Map<string, () => void>();
    const window = {
      isVisible: () => false,
      once: (event: string, listener: () => void) => listeners.set(event, listener),
    };

    handOff.failedAtLaunch(window as never, "corrupt");
    expect(options.failed).not.toHaveBeenCalled();
    listeners.get("show")?.();
    expect(options.failed).toHaveBeenCalledWith({ status: "failed", reason: "corrupt" });

    const shown = setup();
    shown.handOff.failedAtLaunch({ isVisible: () => true, once: vi.fn() } as never, "not-found");
    expect(shown.options.failed).toHaveBeenCalledWith({ status: "failed", reason: "not-found" });
  });
});

describe("handOffWindow (#985)", () => {
  function window(lifecycle: { quitting?: boolean; open?: boolean } = {}, response = 0) {
    const reload = vi.fn();
    const editor = { webContents: { reload } };
    const preferences = {} as PreferencesStore;
    const deps = {
      lifecycle: {
        quitting: lifecycle.quitting ?? false,
        preferences,
        mainWindow: () => (lifecycle.open === false ? undefined : editor),
        focusMainWindow: () => (lifecycle.open === false ? undefined : editor),
      },
      openWindow: vi.fn(),
      dialog: { showMessageBox: vi.fn(async () => ({ response, checkboxChecked: false })) },
    } as unknown as Parameters<typeof handOffWindow>[0];
    return { parts: handOffWindow(deps), deps, reload, editor, preferences };
  }

  it("reloads the open window with the site handed over, and only shows it otherwise", () => {
    const { parts, reload } = window();

    parts.show(false);
    expect(reload).not.toHaveBeenCalled();
    parts.show(true);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("opens a window when none is open, but never while Webforge quits", () => {
    const closed = window({ open: false });
    closed.parts.show(true);
    expect(closed.deps.openWindow).toHaveBeenCalledWith(closed.preferences);

    const quitting = window({ open: false, quitting: true });
    quitting.parts.show(true);
    expect(quitting.deps.openWindow).not.toHaveBeenCalled();
  });

  it("tells the person why the site didn't open, over the window when there is one", async () => {
    const { parts, deps, editor } = window();

    await parts.failed({ status: "failed", reason: "not-found" });

    expect(deps.dialog.showMessageBox).toHaveBeenCalledWith(
      editor,
      expect.objectContaining({ type: "warning" }),
    );
  });

  it("names its buttons, never OK, and says when another file is wanted (#1733)", async () => {
    const { parts, deps, editor } = window();

    await expect(parts.failed({ status: "failed", reason: "not-found" })).resolves.toBe(true);

    expect(deps.dialog.showMessageBox).toHaveBeenCalledWith(editor, {
      type: "warning",
      message:
        "The site file is no longer there, perhaps moved or deleted. Find it, then choose Open a Site\u2026 to open it.",
      buttons: ["Choose Another File\u2026", "Close"],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    await expect(window({}, 1).parts.failed({ status: "failed", reason: "corrupt" })).resolves.toBe(
      false,
    );
  });

  it.each([
    ["saved by a newer version, which no other file fixes (#1733)", "newer-format"],
    ["that couldn't be made, where no file was chosen to open (#3162)", "not-made"],
  ] as const)("offers only Close for a site %s", async (_, reason) => {
    const { parts, deps } = window({ open: false });

    await expect(parts.failed({ status: "failed", reason })).resolves.toBe(false);

    expect(deps.dialog.showMessageBox).toHaveBeenCalledWith(
      expect.objectContaining({ buttons: ["Close"], defaultId: 0, cancelId: 0 }),
    );
  });
});
