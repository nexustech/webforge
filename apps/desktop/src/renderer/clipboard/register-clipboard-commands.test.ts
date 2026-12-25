import { describe, expect, it, vi } from "vitest";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { createCommandRegistry } from "../shell/commands.js";
import { sessionWith } from "../testing/fixtures.js";
import {
  type ClipboardCommandsDeps,
  registerClipboardCommands,
} from "./register-clipboard-commands.js";

/** A clipboard that copies and has nothing to paste. */
const fakeClipboard = () => ({
  write: vi.fn(async () => ({ status: "copied" }) as const),
  read: vi.fn(async () => ({ status: "empty" }) as const),
});

/** What the commands are registered with, as the window gives it, around `clipboard`. */
const depsWith = (clipboard: ClipboardCommandsDeps["clipboard"]): ClipboardCommandsDeps => ({
  clipboard,
  beforeAction: vi.fn(),
  notify: vi.fn(),
  confirmSharedCut: async () => true,
  level: () => "simple",
});

describe("registerClipboardCommands", () => {
  const setup = () => {
    const registry = createCommandRegistry();
    const session = sessionWith();
    const clipboard = fakeClipboard();
    const commands = registerClipboardCommands(registry, session, depsWith(clipboard));
    const enabled = () =>
      [COMMAND_IDS.cut, COMMAND_IDS.copy, COMMAND_IDS.paste, COMMAND_IDS.pasteLinked].map(
        (id) => registry.get(id)?.enabled ?? true,
      );
    return { registry, session, clipboard, commands, enabled };
  };

  it("puts Cut, Copy, Paste and Paste as Linked Copy in the Edit menu, Cut and Copy for a selection only", () => {
    const { registry, commands, enabled } = setup();

    expect(registry.list().map((command) => [command.id, command.menu, command.shortcut])).toEqual([
      ["edit.cut", "edit", "Mod+X"],
      ["edit.copy", "edit", "Mod+C"],
      ["edit.paste", "edit", "Mod+V"],
      ["edit.pasteLinked", "edit", "Mod+Shift+V"],
    ]);
    expect(enabled()).toEqual([false, false, true, true]);
    commands.setSelection("one");
    expect(enabled()).toEqual([true, true, true, true]);
    // Cut and Copy act on one, and say so with more than one selected (#2187).
    commands.setSelection("several");
    expect(enabled()).toEqual([false, false, true, true]);
    expect(registry.get("edit.copy")?.disabledReason).toBe(
      "More than one selected: select just one first.",
    );
  });

  it("records what was typed while a paste was read before it places anything (#2861)", async () => {
    const order: string[] = [];
    const registry = createCommandRegistry();
    const read = async () => {
      order.push("read");
      return { status: "empty" } as const;
    };
    registerClipboardCommands(registry, sessionWith(), {
      ...depsWith({ ...fakeClipboard(), read }),
      beforeAction: () => order.push("recorded"),
      notify: () => order.push("said"),
    });

    await registry.get(COMMAND_IDS.paste)?.run();

    expect(order).toEqual(["recorded", "read", "recorded", "said"]);
  });

  it("starts from the selection as it is, several included (#2251)", () => {
    const registry = createCommandRegistry();
    const session = sessionWith();
    session.selectElements(["a", "b"]);
    registerClipboardCommands(registry, session, depsWith(fakeClipboard()));

    expect(registry.get("edit.copy")).toMatchObject({
      enabled: false,
      disabledReason: "More than one selected: select just one first.",
    });
  });

  it("turns Cut and Paste off while Content mode locks the layout; Copy still works", () => {
    const { commands, enabled } = setup();
    commands.setSelection("one");

    commands.setLayoutLocked(true);
    expect(enabled()).toEqual([false, true, false, false]);
    commands.setLayoutLocked(false);
    expect(enabled()).toEqual([true, true, true, true]);
  });

  it("copies the selected element when Copy runs, and stops when removed", async () => {
    const { registry, session, clipboard, commands } = setup();
    session.select("heading-1");
    commands.setSelection("one");

    registry.run("edit.copy");
    await vi.waitFor(() => expect(clipboard.write).toHaveBeenCalledOnce());

    commands.remove();
    expect(registry.list()).toEqual([]);
  });
});
