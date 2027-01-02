import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import type { WindowSaved } from "../../shared/ipc/project.js";
import { siteWideForTest } from "../testing/fixtures.js";
import type { Autosave, AutosaveState } from "./autosave.js";
import { installSaveTriggers } from "./save-triggers.js";

/** Sets what's typed in the window's fields: whether any changed. */
const finishTyping = vi.hoisted(() => vi.fn((_: { readonly leaving: boolean }) => false));
/** Whether an open dialog has changes. */
const dialogHasChanges = vi.hoisted(() => vi.fn(() => false));
vi.mock("@webforge/editor-ui", async (original) => ({
  ...(await original<object>()),
  finishTyping,
  dialogHasChanges,
}));

function setUp(
  beforeSave: () => Promise<void> = async () => undefined,
  leaves: AutosaveState["status"][] = [],
  siteWide = siteWideForTest(),
) {
  const target = new EventTarget();
  // Saved, unless a test says how each save leaves it.
  const status = createStore<AutosaveState>()(() => ({ status: "saved" }));
  const flush = vi.fn(async () => {
    const left = leaves.shift();
    if (left !== undefined) status.setState({ status: left });
  });
  const autosave: Autosave = { flush, status, dispose: () => undefined };
  const ui = createStore<{ pageId: string }>()(() => ({ pageId: "home" }));
  let flushRequest: ((leaving: boolean) => Promise<WindowSaved>) | undefined;
  const stopFlushRequests = vi.fn();
  const focus = { inApp: false };
  const uninstall = installSaveTriggers({
    target: target as unknown as Window,
    autosave,
    ui,
    onFlushRequest: (save) => {
      flushRequest = save;
      return stopFlushRequests;
    },
    hasFocus: () => focus.inApp,
    beforeSave,
    siteWide,
  });
  const blur = async () => {
    target.dispatchEvent(new Event("blur"));
    await vi.advanceTimersByTimeAsync(0);
  };
  return {
    flush,
    ui,
    blur,
    focus,
    uninstall,
    stopFlushRequests,
    /** What main's request answers of the save; `last` gives the whole answer. */
    flushRequest: () => {
      const request = flushRequest;
      return request && (async (leaving: boolean) => (await request(leaving)).save);
    },
    last: () => flushRequest?.(true),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  finishTyping.mockReset();
  dialogHasChanges.mockReset();
  vi.useRealTimers();
});

describe("installSaveTriggers", () => {
  it("saves when the app loses focus", async () => {
    const { blur, flush } = setUp();

    await blur();

    expect(flush).toHaveBeenCalledTimes(1);
  });

  it("doesn't save when focus only moves into the canvas", async () => {
    const { blur, focus, flush } = setUp();
    focus.inApp = true;

    await blur();

    expect(flush).not.toHaveBeenCalled();
  });

  it("saves when another page is shown, not on other UI changes", () => {
    const { ui, flush } = setUp();

    ui.setState({ pageId: "home" });
    ui.setState({ pageId: "about" });

    expect(flush).toHaveBeenCalledTimes(1);
  });

  it("answers the main process's save requests (close, Ctrl/Cmd+S) with a save", async () => {
    const { flush, flushRequest } = setUp();

    await flushRequest()?.(false);

    expect(flush).toHaveBeenCalledTimes(1);
  });

  it("saves on main's request only once the canvas's held rich text is in (#2430)", async () => {
    let sent: (() => void) | undefined;
    const beforeSave = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          sent = resolve;
        }),
    );
    const { flush, flushRequest } = setUp(beforeSave);

    const saving = flushRequest()?.(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(beforeSave).toHaveBeenCalledTimes(1);
    // However long it takes: the engine's own limit (RICH_TEXT_FLUSH_TIMEOUT_MS), or the canvas
    // going, ends the wait (editor-session.test.ts).
    expect(flush).not.toHaveBeenCalled();

    sent?.();
    await saving;
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it("saves on main's request even when sending the held rich text fails (#2430)", async () => {
    const { flush, flushRequest } = setUp(() => Promise.reject(new Error("no canvas")));

    // Held text that didn't come isn't in the file, whatever the save says (#3018).
    expect(await flushRequest()?.(false)).toBe("not-saved");

    expect(flush).toHaveBeenCalledTimes(1);
  });

  it("tells main whether everything is saved, saving again what was typed meanwhile (#3018)", async () => {
    const saved = setUp();
    expect(await saved.flushRequest()?.(false)).toBe("saved");

    const refused = setUp(undefined, ["error"]);
    expect(await refused.flushRequest()?.(false)).toBe("not-saved");
    expect(refused.flush).toHaveBeenCalledOnce();

    const beforeSave = vi.fn(async () => undefined);
    const typing = setUp(beforeSave, ["unsaved", "unsaved", "saved"]);
    expect(await typing.flushRequest()?.(false)).toBe("saved");
    expect(typing.flush).toHaveBeenCalledTimes(3);
    expect(beforeSave).toHaveBeenCalledTimes(3);
  });

  it("waits for another flush that's saving what was typed meanwhile, before it answers (#3018)", async () => {
    // A page change's flush, say, waited for main's, and has started on the edit.
    const { flush, flushRequest } = setUp(undefined, ["saving", "saved"]);
    expect(await flushRequest()?.(false)).toBe("saved");
    expect(flush).toHaveBeenCalledTimes(2);
  });

  it("ends a save main asked for when the triggers go while the changes are unsaved (#3018)", async () => {
    let sent: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      sent = resolve;
    });
    // Its flushes leave it unsaved, as a stopped autosave's do; the last would end a loop.
    const { flushRequest, uninstall, flush } = setUp(
      () => held,
      ["unsaved", "unsaved", "unsaved", "saved"],
    );
    const answer = flushRequest()?.(false);
    uninstall();
    sent();
    await expect(answer).resolves.toBe("not-saved");
    expect(flush).toHaveBeenCalledOnce();
  });

  it("doesn't wait for held rich text on a blur or a page change, which send it already", async () => {
    const beforeSave = vi.fn(async () => undefined);
    const { blur, ui, flush } = setUp(beforeSave);

    await blur();
    ui.setState({ pageId: "about" });

    expect(flush).toHaveBeenCalledTimes(2);
    expect(beforeSave).not.toHaveBeenCalled();
  });

  it("removes every trigger, including a blur check still pending", async () => {
    const { ui, blur, flush, uninstall, stopFlushRequests } = setUp();
    await blur();
    flush.mockClear();

    uninstall();
    await blur();
    ui.setState({ pageId: "about" });

    expect(flush).not.toHaveBeenCalled();
    expect(stopFlushRequests).toHaveBeenCalled();
  });
});

describe("the fields still being typed in, as main asks for a save (#3261)", () => {
  const SITE_WIDE = { action: "", confirm: "", destructive: false, affectedPages: 1 };

  it("sets them before the canvas's held text and the save, saying whether the site is being left", async () => {
    const order: string[] = [];
    finishTyping.mockImplementation(() => {
      order.push("fields");
      return false;
    });
    const up = setUp(async () => void order.push("held text"));
    up.flush.mockImplementation(async () => void order.push("save"));

    await up.flushRequest()?.(true);
    expect(order).toEqual(["fields", "held text", "save", "fields"]);
    expect(finishTyping).toHaveBeenLastCalledWith({ leaving: true });
    await up.flushRequest()?.(false);
    expect(finishTyping).toHaveBeenLastCalledWith({ leaving: false });
  });

  it("saves again what was typed in one while it saved", async () => {
    finishTyping.mockReturnValueOnce(true).mockReturnValueOnce(true).mockReturnValue(false);
    const { flush, flushRequest } = setUp();
    expect(await flushRequest()?.(true)).toBe("saved");
    expect(flush).toHaveBeenCalledTimes(2);
  });

  it("says whether a dialog has changes once the fields are set, one in its form included (#3244)", async () => {
    dialogHasChanges.mockReturnValue(false);
    const { last } = setUp();
    expect(await last()).toEqual({ save: "saved", dialogHasChanges: false });

    let fields = 0;
    finishTyping.mockImplementation(() => {
      fields += 1;
      // Typed on in, as the save ran: set after it, which is when the dialog has the change.
      if (fields === 2) dialogHasChanges.mockReturnValue(true);
      return false;
    });
    expect(await last()).toEqual({ save: "saved", dialogHasChanges: true });
  });

  it("sets none for the timer's save, a blur or a page change", async () => {
    const { blur, ui } = setUp();
    await blur();
    ui.setState({ pageId: "about" });
    expect(finishTyping).not.toHaveBeenCalled();
  });

  it("waits for a change to the theme to be made, whose version asks for a save of its own meanwhile", async () => {
    const siteWide = siteWideForTest();
    const order: string[] = [];
    const up = setUp(undefined, undefined, siteWide);
    up.flush.mockImplementation(async () => void order.push("save"));
    // The version saved before the change: main asks the window to save first (`saveFirst`).
    siteWide.setBeforeSiteWideAction(async () => {
      await up.flushRequest()?.(false);
      order.push("version");
    });
    finishTyping.mockImplementationOnce(() => {
      void siteWide.beforeUnaskedChange(SITE_WIDE).then(() => order.push("change"));
      return true;
    });

    const answer = up.flushRequest()?.(true);
    await vi.advanceTimersByTimeAsync(10);
    expect(await answer).toBe("saved");
    expect(order).toEqual(["save", "version", "change", "save"]);
  });

  it("waits, when leaving, for a change made just before", async () => {
    const siteWide = siteWideForTest();
    const version = Promise.withResolvers<void>();
    siteWide.setBeforeSiteWideAction(() => version.promise);
    const { flush, flushRequest } = setUp(undefined, undefined, siteWide);
    void siteWide.beforeUnaskedChange(SITE_WIDE);

    const answer = flushRequest()?.(true);
    await vi.advanceTimersByTimeAsync(10);
    expect(flush).not.toHaveBeenCalled();
    version.resolve();
    await vi.advanceTimersByTimeAsync(10);
    expect(await answer).toBe("saved");
    expect(flush).toHaveBeenCalledOnce();
  });
});
