import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import type { SaveAnswer } from "../../shared/ipc/project.js";
import type { Autosave, AutosaveState } from "./autosave.js";
import { installSaveTriggers } from "./save-triggers.js";

function setUp(
  beforeSave: () => Promise<void> = async () => undefined,
  leaves: AutosaveState["status"][] = [],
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
  let flushRequest: (() => Promise<SaveAnswer>) | undefined;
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
    flushRequest: () => flushRequest,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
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

    await flushRequest()?.();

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

    const saving = flushRequest()?.();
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
    expect(await flushRequest()?.()).toBe("not-saved");

    expect(flush).toHaveBeenCalledTimes(1);
  });

  it("tells main whether everything is saved, saving again what was typed meanwhile (#3018)", async () => {
    const saved = setUp();
    expect(await saved.flushRequest()?.()).toBe("saved");

    const refused = setUp(undefined, ["error"]);
    expect(await refused.flushRequest()?.()).toBe("not-saved");
    expect(refused.flush).toHaveBeenCalledOnce();

    const beforeSave = vi.fn(async () => undefined);
    const typing = setUp(beforeSave, ["unsaved", "unsaved", "saved"]);
    expect(await typing.flushRequest()?.()).toBe("saved");
    expect(typing.flush).toHaveBeenCalledTimes(3);
    expect(beforeSave).toHaveBeenCalledTimes(3);
  });

  it("waits for another flush that's saving what was typed meanwhile, before it answers (#3018)", async () => {
    // A page change's flush, say, waited for main's, and has started on the edit.
    const { flush, flushRequest } = setUp(undefined, ["saving", "saved"]);
    expect(await flushRequest()?.()).toBe("saved");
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
    const answer = flushRequest()?.();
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
