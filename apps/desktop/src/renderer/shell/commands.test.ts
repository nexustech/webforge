// @vitest-environment happy-dom

import { isMac, toast } from "@webforge/editor-ui";
import { reason, t } from "@webforge/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EditorUsage } from "../../shared/usage.js";
import { setFailureLog } from "../log.js";
import { testCommandId } from "../testing/command-ids.js";
import { setUsageLog } from "../usage.js";
import { COMMAND_IDS, type CommandId, isCommandId } from "./command-ids.js";
import {
  availability,
  type CommandRegistry,
  createCommandRegistry,
  installCommandShortcuts,
  matchesShortcut,
  onKeyboard,
  withShortcut,
} from "./commands.js";
import type { StandardShortcut } from "./shortcut-standard.js";

/** Registers a command for each of `runs`, named by its id. */
function registerEach(
  registry: CommandRegistry,
  runs: Partial<Record<CommandId, () => void>>,
): void {
  for (const id of Object.keys(runs).filter(isCommandId)) {
    registry.register({ id, label: id, run: runs[id] ?? (() => undefined) });
  }
}

/** A registry whose commands take their keys from `shortcuts` instead of the app's standard. */
const withKeys = (
  shortcuts: Partial<Record<CommandId, Omit<StandardShortcut, "group">>>,
  mac?: boolean,
) => {
  const standard: Partial<Record<CommandId, StandardShortcut>> = {};
  for (const id of Object.keys(shortcuts).filter(isCommandId)) {
    const entry = shortcuts[id];
    if (entry !== undefined) standard[id] = { group: "edit", ...entry };
  }
  return createCommandRegistry({ shortcuts: standard, ...(mac === undefined ? {} : { mac }) });
};

describe("createCommandRegistry", () => {
  it("registers, lists and runs commands", () => {
    const registry = createCommandRegistry();
    const run = vi.fn();
    registry.register({ id: COMMAND_IDS.about, label: "A", run });
    registry.register({ id: COMMAND_IDS.licences, label: "B", run: vi.fn() });

    expect(registry.list().map((command) => command.id)).toEqual([
      COMMAND_IDS.about,
      COMMAND_IDS.licences,
    ]);
    expect(registry.run(COMMAND_IDS.about)).toBe(true);
    expect(run).toHaveBeenCalledOnce();
    expect(registry.run(testCommandId("missing"))).toBe(false);
  });

  it("refuses a second command with the same id", () => {
    const registry = createCommandRegistry();
    registry.register({ id: COMMAND_IDS.about, label: "A", run: vi.fn() });

    expect(() =>
      registry.register({ id: COMMAND_IDS.about, label: "Again", run: vi.fn() }),
    ).toThrow(/already/);
  });

  it("doesn't run a disabled command, and enables it on update", () => {
    const registry = createCommandRegistry();
    const run = vi.fn();
    registry.register({
      id: COMMAND_IDS.undo,
      label: "Undo",
      enabled: false,
      disabledReason: reason("shell.disabled.noSelection"),
      run,
    });

    expect(registry.run(COMMAND_IDS.undo)).toBe(false);
    registry.update(COMMAND_IDS.undo, { enabled: true });
    expect(registry.run(COMMAND_IDS.undo)).toBe(true);
    expect(run).toHaveBeenCalledOnce();
  });

  it("says why a command is disabled, and forgets why once it's enabled (#1010)", () => {
    const registry = createCommandRegistry();
    const listener = vi.fn();
    registry.register({
      id: COMMAND_IDS.undo,
      label: "Undo",
      ...availability(reason("editor.undo.none")),
      run: vi.fn(),
    });
    registry.subscribe(listener);

    expect(registry.get(COMMAND_IDS.undo)).toMatchObject({
      enabled: false,
      disabledReason: "Nothing to undo.",
    });
    registry.update(COMMAND_IDS.undo, availability(reason("editor.redo.none")));
    expect(registry.get(COMMAND_IDS.undo)?.disabledReason).toBe("Nothing to redo.");
    registry.update(COMMAND_IDS.undo, availability(undefined));
    expect(registry.get(COMMAND_IDS.undo)).toMatchObject({
      enabled: true,
      disabledReason: undefined,
    });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(registry.run(COMMAND_IDS.undo)).toBe(true);
  });

  it("can't be off without a reason, in a spec or a change (#2187)", () => {
    const registry = createCommandRegistry();
    // @ts-expect-error: off only with why: a disabled command always has a reason.
    registry.register({ id: COMMAND_IDS.about, label: "A", enabled: false, run: vi.fn() });
    // @ts-expect-error: nor turned off by a change without one.
    registry.update(COMMAND_IDS.about, { enabled: false });
    // @ts-expect-error: nor given a reason while it's on.
    registry.update(COMMAND_IDS.about, {
      enabled: true,
      disabledReason: reason("editor.undo.none"),
    });
    registry.update(COMMAND_IDS.about, {
      enabled: false,
      disabledReason: reason("editor.undo.none"),
    });
    expect(registry.get(COMMAND_IDS.about)?.disabledReason).toBe("Nothing to undo.");
    // A change of its label alone keeps it off, with its reason.
    registry.update(COMMAND_IDS.about, { label: "B" });
    expect(registry.get(COMMAND_IDS.about)).toMatchObject({
      enabled: false,
      disabledReason: "Nothing to undo.",
    });
    // On again, it drops the reason.
    registry.update(COMMAND_IDS.about, { enabled: true });
    expect(registry.get(COMMAND_IDS.about)?.disabledReason).toBeUndefined();
  });

  it("takes a reason from reason(key) only, never text written out (#1796)", () => {
    // @ts-expect-error: "Argument of type 'string' is not assignable to parameter of type
    // 'DisabledReasonText'."
    expect(availability("Nothing to redo.").enabled).toBe(false);
  });

  it("tells subscribers about changes and keeps the list stable otherwise", () => {
    const registry = createCommandRegistry();
    const listener = vi.fn();
    const stop = registry.subscribe(listener);
    const remove = registry.register({ id: COMMAND_IDS.about, label: "A", run: vi.fn() });
    const before = registry.list();

    registry.update(COMMAND_IDS.about, { label: "A" });
    registry.update(testCommandId("missing"), {
      enabled: false,
      disabledReason: reason("shell.disabled.noSelection"),
    });
    expect(registry.list()).toBe(before);
    expect(listener).toHaveBeenCalledTimes(1);

    registry.update(COMMAND_IDS.about, { label: "Renamed" });
    remove();
    expect(listener).toHaveBeenCalledTimes(3);
    expect(registry.list()).toEqual([]);

    stop();
    registry.register({ id: COMMAND_IDS.licences, label: "B", run: vi.fn() });
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("ignores a stale unregister after the id was registered again", () => {
    const registry = createCommandRegistry();
    const removeFirst = registry.register({ id: COMMAND_IDS.about, label: "First", run: vi.fn() });
    removeFirst();
    registry.register({ id: COMMAND_IDS.about, label: "Second", run: vi.fn() });

    removeFirst();

    expect(registry.get(COMMAND_IDS.about)?.label).toBe("Second");
  });

  it("runs nothing while paused, until every pause is resumed", () => {
    const registry = createCommandRegistry();
    const run = vi.fn();
    registry.register({ id: COMMAND_IDS.about, label: "A", run });

    const resumeFirst = registry.pause();
    const resumeSecond = registry.pause();
    expect(registry.run(COMMAND_IDS.about)).toBe(false);
    resumeFirst();
    resumeFirst();
    expect(registry.run(COMMAND_IDS.about)).toBe(false);
    resumeSecond();

    expect(registry.run(COMMAND_IDS.about)).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("gives a command its keys from the standard, showing the first the keyboard has", () => {
    const shortcuts = {
      [COMMAND_IDS.delete]: { keys: ["Delete", "Mod+Backspace"], text: true as const },
      [COMMAND_IDS.commandBox]: { keys: ["Mod+P", "Mod+K"], text: ["Mod+K"] },
    };
    const windows = withKeys(shortcuts, false);
    const mac = withKeys(shortcuts, true);
    for (const registry of [windows, mac]) {
      registry.register({ id: COMMAND_IDS.delete, label: "Delete", run: vi.fn() });
      registry.register({ id: COMMAND_IDS.commandBox, label: "Box", run: vi.fn() });
      registry.register({ id: COMMAND_IDS.about, label: "No keys", run: vi.fn() });
    }

    expect(windows.get(COMMAND_IDS.delete)).toMatchObject({
      shortcut: "Delete",
      extraShortcuts: ["Mod+Backspace"],
      textKeys: ["Delete", "Mod+Backspace"],
    });
    // A Mac keyboard has no Delete key.
    expect(mac.get(COMMAND_IDS.delete)).toMatchObject({
      shortcut: "Mod+Backspace",
      extraShortcuts: ["Delete"],
    });
    expect(windows.get(COMMAND_IDS.commandBox)).toMatchObject({
      shortcut: "Mod+P",
      extraShortcuts: ["Mod+K"],
      textKeys: ["Mod+K"],
    });
    expect(windows.get(COMMAND_IDS.about)).toEqual({
      id: COMMAND_IDS.about,
      label: "No keys",
      run: expect.any(Function),
    });
  });

  it("logs a failed asynchronous command by its code, without throwing (R12)", async () => {
    const failures = vi.fn(async () => null);
    setFailureLog(failures);
    const registry = createCommandRegistry();
    registry.register({
      id: COMMAND_IDS.about,
      label: "A",
      run: () => Promise.reject(new TypeError("boom")),
    });

    expect(registry.run(COMMAND_IDS.about)).toBe(true);
    await vi.waitFor(() =>
      expect(failures).toHaveBeenCalledWith("command.help.about", "TypeError"),
    );
    setFailureLog(undefined);
  });

  it("says a command failed where nothing else does, with none of the error's words (#3162)", async () => {
    const said = vi.spyOn(toast, "error");
    const registry = createCommandRegistry();
    const run = () => Promise.reject(new Error("C:\\Sites\\Rosa.wforge: secret words"));
    registry.register({ id: COMMAND_IDS.about, label: "A", run });

    registry.run(COMMAND_IDS.about);

    await vi.waitFor(() => expect(said).toHaveBeenCalled());
    expect(said.mock.calls).toEqual([[t("app.commandFailed")]]);
    said.mockRestore();
  });

  it("says nothing of a command that ends, as one called off does (#3162)", async () => {
    const said = vi.spyOn(toast, "error");
    const registry = createCommandRegistry();
    registry.register({ id: COMMAND_IDS.about, label: "A", run: async () => undefined });

    registry.run(COMMAND_IDS.about);

    await new Promise((resolve) => setTimeout(resolve));
    expect(said).not.toHaveBeenCalled();
    said.mockRestore();
  });
});

describe("shortcuts", () => {
  const key = (init: KeyboardEventInit) =>
    new KeyboardEvent("keydown", { ...init, cancelable: true });

  it("matches Mod as Ctrl on Windows and Cmd on macOS", () => {
    expect(matchesShortcut(key({ key: "k", ctrlKey: true }), "Mod+K", false)).toBe(true);
    expect(matchesShortcut(key({ key: "k", metaKey: true }), "Mod+K", false)).toBe(false);
    expect(matchesShortcut(key({ key: "k", metaKey: true }), "Mod+K", true)).toBe(true);
    expect(matchesShortcut(key({ key: "K", ctrlKey: true, shiftKey: true }), "Mod+K", false)).toBe(
      false,
    );
    expect(
      matchesShortcut(key({ key: "Z", ctrlKey: true, shiftKey: true }), "Mod+Shift+Z", false),
    ).toBe(true);
  });

  it("matches a letter with Option on a Mac by the key's place, as Option changes the character", () => {
    // ⌘⌥S types ß on a Mac keyboard, ⌘⌥B ∫.
    expect(
      matchesShortcut(
        key({ key: "ß", code: "KeyS", metaKey: true, altKey: true }),
        "Mod+Alt+S",
        true,
      ),
    ).toBe(true);
    expect(
      matchesShortcut(
        key({ key: "∫", code: "KeyB", metaKey: true, altKey: true }),
        "Mod+Alt+B",
        true,
      ),
    ).toBe(true);
    expect(
      matchesShortcut(
        key({ key: "∫", code: "KeyB", metaKey: true, altKey: true }),
        "Mod+Alt+C",
        true,
      ),
    ).toBe(false);
    // Without Alt the character decides, so other layouts keep their letters.
    expect(matchesShortcut(key({ key: "z", code: "KeyY", ctrlKey: true }), "Mod+Z", false)).toBe(
      true,
    );
    expect(matchesShortcut(key({ key: "z", code: "KeyY", ctrlKey: true }), "Mod+Y", false)).toBe(
      false,
    );
  });

  it("matches symbols and digits with whatever Shift the keyboard layout needs", () => {
    // `?` is Shift+/ on a US keyboard; Ctrl+Shift+= or the keypad's + make `+`.
    expect(matchesShortcut(key({ key: "?", shiftKey: true }), "?", false)).toBe(true);
    expect(matchesShortcut(key({ key: "?" }), "?", false)).toBe(true);
    expect(
      matchesShortcut(key({ key: "+", ctrlKey: true, shiftKey: true }), "Mod+Plus", false),
    ).toBe(true);
    // AZERTY's 0 needs Shift.
    expect(matchesShortcut(key({ key: "0", ctrlKey: true, shiftKey: true }), "Mod+0", false)).toBe(
      true,
    );
    // Letters still tell Shift apart.
    expect(matchesShortcut(key({ key: "V", ctrlKey: true, shiftKey: true }), "Mod+V", false)).toBe(
      false,
    );
    expect(matchesShortcut(key({ key: "/", ctrlKey: true }), "?", false)).toBe(false);
  });

  it("gives a label the shortcut the standard has for a command (#1011)", () => {
    expect(withShortcut("Mobile", "view.mobile", false)).toBe("Mobile (Ctrl+3)");
    expect(withShortcut("Mobile", "view.mobile", true)).toBe("Mobile (⌘3)");
    // The first of its keys: Zoom In has Mod+= and Mod+Plus.
    expect(withShortcut("Zoom In", "view.zoomIn", false)).toBe("Zoom In (Ctrl+=)");
    expect(withShortcut("About", COMMAND_IDS.about, false)).toBe("About");
  });

  it("never matches modifiers alone, held while dragging (1.35), and matches Shift+Space", () => {
    expect(
      matchesShortcut(key({ key: "Shift", ctrlKey: true, shiftKey: true }), "Mod+Shift", false),
    ).toBe(false);
    expect(matchesShortcut(key({ key: " ", shiftKey: true }), "Shift+Space", false)).toBe(true);
  });

  it("knows a Mac keyboard has no Delete key", () => {
    expect(onKeyboard("Delete", true)).toBe(false);
    expect(onKeyboard("Delete", false)).toBe(true);
    expect(onKeyboard("Mod+Backspace", true)).toBe(true);
  });

  describe("installCommandShortcuts", () => {
    let remove: () => void = () => {};
    afterEach(() => remove());

    it("runs the command whose shortcut was pressed, once", () => {
      const registry = withKeys({ [COMMAND_IDS.commandBox]: { keys: ["Mod+K"] } });
      const run = vi.fn();
      registry.register({ id: COMMAND_IDS.commandBox, label: "Box", run });
      remove = installCommandShortcuts(window, registry);
      const ctrl = !isMac();

      const event = key({ key: "k", ctrlKey: ctrl, metaKey: !ctrl });
      window.dispatchEvent(event);

      expect(run).toHaveBeenCalledOnce();
      expect(event.defaultPrevented).toBe(true);
    });

    it("leaves a character typed with AltGr to the text, but runs Ctrl+Alt shortcuts (#290)", () => {
      const registry = withKeys({
        [COMMAND_IDS.saveVersion]: { keys: ["Mod+Alt+S"] },
        [COMMAND_IDS.pasteStyle]: { keys: ["Mod+Alt+V"] },
        [COMMAND_IDS.moveUp]: { keys: ["Mod+Alt+ArrowUp"] },
      });
      const run = { saveVersion: vi.fn(), pasteStyle: vi.fn(), moveUp: vi.fn() };
      registerEach(registry, {
        [COMMAND_IDS.saveVersion]: run.saveVersion,
        [COMMAND_IDS.pasteStyle]: run.pasteStyle,
        [COMMAND_IDS.moveUp]: run.moveUp,
      });
      remove = installCommandShortcuts(window, registry);
      const ctrl = !isMac();
      /** A Ctrl+Alt press as Chromium reports it on Windows with an AltGr layout: AltGraph set. */
      const chromium = (init: { key: string; code: string }) => {
        const event = key({ ...init, ctrlKey: ctrl, metaKey: !ctrl, altKey: true });
        Object.defineProperty(event, "getModifierState", {
          value: (modifier: string) => modifier === "AltGraph",
        });
        return event;
      };

      // Hungarian AltGr+V types @: the text's.
      const typed = chromium({ key: "@", code: "KeyV" });
      window.dispatchEvent(typed);
      // Polish AltGr+S types ś: the text's too.
      window.dispatchEvent(chromium({ key: "ś", code: "KeyS" }));
      expect(run.pasteStyle).not.toHaveBeenCalled();
      expect(run.saveVersion).not.toHaveBeenCalled();
      expect(typed.defaultPrevented).toBe(false);

      // German Ctrl+Alt+S types nothing (key "s", its own letter): Save version runs. So do the
      // arrows, which type no character.
      window.dispatchEvent(chromium({ key: "s", code: "KeyS" }));
      window.dispatchEvent(chromium({ key: "ArrowUp", code: "ArrowUp" }));
      expect(run.saveVersion).toHaveBeenCalledOnce();
      expect(run.moveUp).toHaveBeenCalledOnce();
    });

    it("tells the right panels' Ctrl+Alt+Shift+B from the left panels' Ctrl+Alt+B, on an AltGr layout too (#1412)", () => {
      const registry = withKeys({
        [COMMAND_IDS.toggleLeftPanels]: { keys: ["Mod+Alt+B"] },
        [COMMAND_IDS.toggleRightPanels]: { keys: ["Mod+Alt+Shift+B"] },
      });
      const run = { left: vi.fn(), right: vi.fn() };
      registerEach(registry, {
        [COMMAND_IDS.toggleLeftPanels]: run.left,
        [COMMAND_IDS.toggleRightPanels]: run.right,
      });
      remove = installCommandShortcuts(window, registry);
      const ctrl = !isMac();
      // As Chromium reports Ctrl+Alt on Windows with an AltGr layout (Czech, Hungarian): AltGraph
      // set. Shift+AltGr+B types nothing there, so the key is the letter's own.
      const chromium = (init: { key: string; shiftKey: boolean }) => {
        const event = key({ ...init, code: "KeyB", ctrlKey: ctrl, metaKey: !ctrl, altKey: true });
        Object.defineProperty(event, "getModifierState", {
          value: (modifier: string) => modifier === "AltGraph",
        });
        return event;
      };

      window.dispatchEvent(chromium({ key: "B", shiftKey: true }));
      expect(run.right).toHaveBeenCalledOnce();
      expect(run.left).not.toHaveBeenCalled();
      window.dispatchEvent(chromium({ key: "b", shiftKey: false }));
      expect(run.left).toHaveBeenCalledOnce();
      expect(run.right).toHaveBeenCalledOnce();
    });

    it("matches Cmd+Option+Shift+B on a Mac by the key's place, as Option types ı (#1412)", () => {
      expect(
        matchesShortcut(
          key({ key: "ı", code: "KeyB", metaKey: true, altKey: true, shiftKey: true }),
          "Mod+Alt+Shift+B",
          true,
        ),
      ).toBe(true);
      expect(
        matchesShortcut(
          key({ key: "ı", code: "KeyB", metaKey: true, altKey: true, shiftKey: true }),
          "Mod+Alt+B",
          true,
        ),
      ).toBe(false);
    });

    it("runs the interface zoom's Ctrl+Alt+= and Ctrl+Alt+− on an AltGr layout, but leaves AltGr+ß to the text", () => {
      const registry = withKeys({
        [COMMAND_IDS.interfaceZoomIn]: { keys: ["Mod+Alt+="] },
        [COMMAND_IDS.interfaceZoomOut]: { keys: ["Mod+Alt+-"] },
      });
      const run = { zoomIn: vi.fn(), zoomOut: vi.fn() };
      registerEach(registry, {
        [COMMAND_IDS.interfaceZoomIn]: run.zoomIn,
        [COMMAND_IDS.interfaceZoomOut]: run.zoomOut,
      });
      remove = installCommandShortcuts(window, registry);
      const ctrl = !isMac();
      const chromium = (init: { key: string; code: string }) => {
        const event = key({ ...init, ctrlKey: ctrl, metaKey: !ctrl, altKey: true });
        Object.defineProperty(event, "getModifierState", {
          value: (modifier: string) => modifier === "AltGraph",
        });
        return event;
      };

      // UK English has AltGr (for € and é): Ctrl+Alt+= and Ctrl+Alt+− type nothing there.
      window.dispatchEvent(chromium({ key: "=", code: "Equal" }));
      window.dispatchEvent(chromium({ key: "-", code: "Minus" }));
      expect(run.zoomIn).toHaveBeenCalledOnce();
      expect(run.zoomOut).toHaveBeenCalledOnce();

      // German AltGr+ß types a backslash: the text's.
      const typed = chromium({ key: "\\", code: "Minus" });
      window.dispatchEvent(typed);
      expect(run.zoomOut).toHaveBeenCalledOnce();
      expect(typed.defaultPrevented).toBe(false);
    });

    it("runs a command from its extra shortcuts too", () => {
      const registry = withKeys({ [COMMAND_IDS.commandBox]: { keys: ["Mod+P", "Mod+K"] } });
      const run = vi.fn();
      registry.register({ id: COMMAND_IDS.commandBox, label: "Palette", run });
      remove = installCommandShortcuts(window, registry);
      const ctrl = !isMac();

      window.dispatchEvent(key({ key: "p", ctrlKey: ctrl, metaKey: !ctrl }));
      window.dispatchEvent(key({ key: "k", ctrlKey: ctrl, metaKey: !ctrl }));

      expect(run).toHaveBeenCalledTimes(2);
    });

    it("leaves keys alone that were handled already, repeat or match no command", () => {
      const registry = withKeys({ [COMMAND_IDS.commandBox]: { keys: ["Mod+K"] } });
      const run = vi.fn();
      registry.register({ id: COMMAND_IDS.commandBox, label: "Box", run });
      remove = installCommandShortcuts(window, registry);
      const ctrl = !isMac();

      const handled = key({ key: "k", ctrlKey: ctrl, metaKey: !ctrl });
      handled.preventDefault();
      window.dispatchEvent(handled);
      window.dispatchEvent(key({ key: "k", ctrlKey: ctrl, metaKey: !ctrl, repeat: true }));
      const other = key({ key: "j", ctrlKey: ctrl, metaKey: !ctrl });
      window.dispatchEvent(other);

      expect(run).not.toHaveBeenCalled();
      expect(other.defaultPrevented).toBe(false);
    });

    it("leaves text shortcuts (Copy) to a text field or selected text", () => {
      const registry = withKeys({ [COMMAND_IDS.copy]: { keys: ["Mod+C"], text: true } });
      const run = vi.fn();
      registry.register({ id: COMMAND_IDS.copy, label: "Copy", run });
      remove = installCommandShortcuts(window, registry);
      const ctrl = !isMac();
      const copy = () => key({ key: "c", ctrlKey: ctrl, metaKey: !ctrl, bubbles: true });

      const input = document.createElement("input");
      const paragraph = document.createElement("p");
      paragraph.textContent = "Opening times";
      document.body.append(input, paragraph);
      try {
        input.dispatchEvent(copy());
        window.getSelection()?.selectAllChildren(paragraph);
        window.dispatchEvent(copy());
        expect(run).not.toHaveBeenCalled();

        window.getSelection()?.removeAllRanges();
        const event = copy();
        window.dispatchEvent(event);
        expect(run).toHaveBeenCalledOnce();
        expect(event.defaultPrevented).toBe(true);
        // A checkbox has no text to copy: the command runs.
        input.type = "checkbox";
        input.dispatchEvent(copy());
        expect(run).toHaveBeenCalledTimes(2);
      } finally {
        input.remove();
        paragraph.remove();
      }
    });

    it("leaves Delete and Mod+Backspace to text being edited, rich text too (1.30)", () => {
      const registry = withKeys({
        [COMMAND_IDS.delete]: { keys: ["Delete", "Mod+Backspace"], text: true },
      });
      const run = vi.fn();
      registry.register({ id: COMMAND_IDS.delete, label: "Delete", run });
      remove = installCommandShortcuts(window, registry);
      const ctrl = !isMac();
      const modBackspace = () =>
        key({ key: "Backspace", ctrlKey: ctrl, metaKey: !ctrl, bubbles: true });
      // The rich-text editor's element, and the element selected on the canvas.
      const text = document.createElement("div");
      text.setAttribute("contenteditable", "true");
      const selected = document.createElement("div");
      document.body.append(text, selected);
      try {
        text.dispatchEvent(key({ key: "Delete", bubbles: true }));
        text.dispatchEvent(key({ key: "Backspace", bubbles: true }));
        // Deletes a word there.
        text.dispatchEvent(modBackspace());
        expect(run).not.toHaveBeenCalled();

        selected.dispatchEvent(modBackspace());
        selected.dispatchEvent(key({ key: "Delete", bubbles: true }));
        expect(run).toHaveBeenCalledTimes(2);
      } finally {
        text.remove();
        selected.remove();
      }
    });

    it("leaves only a command's text keys to text: Mod+K makes a link there, Mod+P still opens", () => {
      const registry = withKeys({
        [COMMAND_IDS.commandBox]: { keys: ["Mod+P", "Mod+K"], text: ["Mod+K"] },
      });
      const run = vi.fn();
      registry.register({ id: COMMAND_IDS.commandBox, label: "Box", run });
      remove = installCommandShortcuts(window, registry);
      const ctrl = !isMac();
      const text = document.createElement("div");
      text.setAttribute("contenteditable", "true");
      document.body.append(text);
      try {
        text.dispatchEvent(key({ key: "k", ctrlKey: ctrl, metaKey: !ctrl, bubbles: true }));
        expect(run).not.toHaveBeenCalled();
        text.dispatchEvent(key({ key: "p", ctrlKey: ctrl, metaKey: !ctrl, bubbles: true }));
        expect(run).toHaveBeenCalledOnce();
      } finally {
        text.remove();
      }
    });

    it("runs no command, Mod keys included, while a dialog or a menu has the keys", () => {
      const registry = withKeys({ [COMMAND_IDS.duplicate]: { keys: ["Mod+D"] } });
      const run = vi.fn();
      registry.register({ id: COMMAND_IDS.duplicate, label: "Duplicate", run });
      remove = installCommandShortcuts(window, registry);
      const ctrl = !isMac();
      const dialog = document.createElement("div");
      dialog.setAttribute("role", "dialog");
      const inDialog = document.createElement("p");
      dialog.append(inDialog);
      document.body.append(dialog);
      const press = (on: EventTarget) =>
        on.dispatchEvent(key({ key: "d", ctrlKey: ctrl, metaKey: !ctrl, bubbles: true }));
      try {
        // A popover, say: it has the keys only while the focus is in it.
        press(inDialog);
        expect(run).not.toHaveBeenCalled();
        press(document.body);
        expect(run).toHaveBeenCalledOnce();
        // A menu open, with the key pressed elsewhere: still nothing (a real dialog, a question and
        // a popover: `native-menus-dialogs.test.tsx`).
        dialog.setAttribute("role", "menu");
        press(document.body);
        expect(run).toHaveBeenCalledOnce();
        // A menu closing, still in the page for its animation: the keys are the page's again.
        dialog.setAttribute("data-state", "closed");
        press(document.body);
        expect(run).toHaveBeenCalledTimes(2);
        // Not with the focus still in the menu: the command chosen there may not have run yet.
        press(inDialog);
        expect(run).toHaveBeenCalledTimes(2);
        // With it still in a dialog closing, they're the page's: but not for a key held down since.
        for (const [times, role] of [
          [3, "dialog"],
          [4, "alertdialog"],
        ] as const) {
          dialog.setAttribute("role", role);
          inDialog.dispatchEvent(
            key({ key: "d", ctrlKey: ctrl, metaKey: !ctrl, bubbles: true, repeat: true }),
          );
          expect(run).toHaveBeenCalledTimes(times - 1);
          press(inDialog);
          expect(run).toHaveBeenCalledTimes(times);
        }
        // The press that closes it is its own, and the next one is the page's.
        dialog.setAttribute("data-state", "open");
        dialog.addEventListener("keydown", () => dialog.setAttribute("data-state", "closed"));
        press(inDialog);
        expect(run).toHaveBeenCalledTimes(4);
        press(inDialog);
        expect(run).toHaveBeenCalledTimes(5);
      } finally {
        dialog.remove();
      }
    });

    it("runs a function key marked everywhere in a field or on a button too, but not in a dialog (5.5)", () => {
      const registry = withKeys({
        [COMMAND_IDS.nextRegion]: { keys: ["F6"], everywhere: true },
        [COMMAND_IDS.rename]: { keys: ["F2"] },
      });
      const next = vi.fn();
      const rename = vi.fn();
      registry.register({
        id: COMMAND_IDS.nextRegion,
        label: "Next Part of the Window",
        run: next,
      });
      registry.register({ id: COMMAND_IDS.rename, label: "Rename…", run: rename });
      expect(registry.get(COMMAND_IDS.nextRegion)?.everywhere).toBe(true);
      expect(registry.get(COMMAND_IDS.rename)?.everywhere).toBeUndefined();
      remove = installCommandShortcuts(window, registry);
      const field = document.createElement("input");
      const button = document.createElement("button");
      const dialog = document.createElement("div");
      dialog.setAttribute("role", "dialog");
      const inDialog = document.createElement("input");
      dialog.append(inDialog);
      document.body.append(field, button, dialog);

      for (const target of [field, button, inDialog]) {
        target.dispatchEvent(key({ key: "F6", bubbles: true }));
        target.dispatchEvent(key({ key: "F2", bubbles: true }));
      }

      // In the field and on the button, but a dialog keeps its keys.
      expect(next).toHaveBeenCalledTimes(2);
      expect(rename).not.toHaveBeenCalled();

      // Editable text that keeps its keys to itself, as the page's does, doesn't keep F6.
      const text = document.createElement("span");
      text.contentEditable = "true";
      text.addEventListener("keydown", (event) => event.stopPropagation());
      document.body.append(text);
      text.dispatchEvent(key({ key: "F6", bubbles: true }));
      expect(next).toHaveBeenCalledTimes(3);
      text.remove();
      field.remove();
      button.remove();
      dialog.remove();
    });
    it("leaves plain-key shortcuts to a focused field, list or editable text", () => {
      const registry = withKeys({
        [COMMAND_IDS.delete]: { keys: ["Delete"] },
        [COMMAND_IDS.commandBox]: { keys: ["Mod+K"] },
      });
      const remove_ = vi.fn();
      const box = vi.fn();
      registry.register({ id: COMMAND_IDS.delete, label: "Delete", run: remove_ });
      registry.register({ id: COMMAND_IDS.commandBox, label: "Box", run: box });
      remove = installCommandShortcuts(window, registry);
      const field = document.createElement("input");
      document.body.append(field);
      const ctrl = !isMac();

      const list = document.createElement("div");
      list.setAttribute("role", "listbox");
      const plain = document.createElement("div");
      const dialog = document.createElement("div");
      dialog.setAttribute("role", "dialog");
      const inDialog = document.createElement("p");
      dialog.append(inDialog);
      document.body.append(dialog);
      // dnd-kit's draggable items are role="button" but take arrows only while dragged.
      const draggable = document.createElement("div");
      draggable.setAttribute("role", "button");
      draggable.setAttribute("aria-roledescription", "draggable");
      document.body.append(list, plain, draggable);

      field.dispatchEvent(key({ key: "Delete", bubbles: true }));
      list.dispatchEvent(key({ key: "Delete", bubbles: true }));
      field.dispatchEvent(key({ key: "k", ctrlKey: ctrl, metaKey: !ctrl, bubbles: true }));
      document.body.dispatchEvent(key({ key: "Delete", bubbles: true }));
      // A focused element that is only selectable, such as the canvas's selected element.
      plain.dispatchEvent(key({ key: "Delete", bubbles: true }));
      draggable.dispatchEvent(key({ key: "Delete", bubbles: true }));
      inDialog.dispatchEvent(key({ key: "Delete", bubbles: true }));

      expect(box).toHaveBeenCalledOnce();
      expect(remove_).toHaveBeenCalledTimes(3);
      field.remove();
      list.remove();
      plain.remove();
      draggable.remove();
      dialog.remove();
    });
  });
});

describe("the usage summary's count of commands (5.40)", () => {
  afterEach(() => {
    setUsageLog(undefined);
  });

  it("counts a command run by its listed name: a site's id never, and an unlisted one not at all", () => {
    const counted = vi.fn(async (_usage: EditorUsage) => null);
    setUsageLog(counted);
    const registry = createCommandRegistry();
    // Open Crash Reports Folder is a command the summary doesn't count (UNCOUNTED, BD-1).
    const ids: readonly CommandId[] = [
      COMMAND_IDS.undo,
      "site.openRecent.0c1d2e3f",
      COMMAND_IDS.openCrashReports,
      COMMAND_IDS.about,
    ];
    for (const id of ids) {
      registry.register({ id, label: id, run: () => undefined });
    }
    registry.register({
      id: "site.export",
      label: "Export",
      enabled: false,
      disabledReason: reason("shell.disabled.noSelection"),
      run: () => undefined,
    });

    for (const id of [...ids.slice(0, 3), COMMAND_IDS.exportSite]) {
      registry.run(id);
    }

    expect(counted.mock.calls.map(([usage]) => usage)).toEqual([
      { kind: "command", id: "edit.undo" },
      { kind: "command", id: "site.openRecent" },
    ]);
  });
});
