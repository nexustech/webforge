import { isMac } from "@webforge/editor-ui";
import { createFakeEngine } from "@webforge/test-utils/renderer";
import { describe, expect, it, vi } from "vitest";
import { COMMAND_IDS, type CommandId } from "../shell/command-ids.js";
import { createCommandRegistry } from "../shell/commands.js";
import { type CanvasCommandsDeps, registerCanvasCommands } from "./canvas-commands.js";

/** What the canvas's commands are registered with, as the editor gives it, on `engine`. */
const depsFor = (
  engine: CanvasCommandsDeps["engine"],
  deps: Partial<CanvasCommandsDeps> = {},
): CanvasCommandsDeps => ({
  engine,
  beforeAction: () => undefined,
  bulk: () => undefined,
  ...deps,
});

describe("registerCanvasCommands", () => {
  it("registers the keyboard actions with their shortcuts, the edits in the Edit menu", () => {
    const registry = createCommandRegistry();
    registerCanvasCommands(registry, depsFor(createFakeEngine()));

    expect(
      registry.list().map((command) => [command.id, command.shortcut, command.menu ?? null]),
    ).toEqual([
      ["edit.duplicate", "Mod+D", "edit"],
      // A Mac keyboard has no Delete key, so Delete's command shows Mod+Backspace there.
      ["edit.delete", isMac() ? "Mod+Backspace" : "Delete", "edit"],
      // F-ED-27's keys: Mod+Alt+arrows move, Mod+arrows walk the page's tree.
      ["edit.moveUp", "Mod+Alt+ArrowUp", "edit"],
      ["edit.moveDown", "Mod+Alt+ArrowDown", "edit"],
      ["edit.editText", "Enter", "edit"],
      ["edit.clearText", "Backspace", null],
      ["edit.selectParent", "Mod+ArrowUp", "edit"],
      ["edit.selectChild", "Mod+ArrowDown", "edit"],
      ["edit.selectPreviousSibling", "Mod+ArrowLeft", null],
      ["edit.selectNextSibling", "Mod+ArrowRight", null],
      ["edit.selectPrevious", "ArrowUp", null],
      ["edit.selectNext", "ArrowDown", null],
    ]);
    // Text's own keys there (caret moves, Mod+Backspace deletes a word): left to the text while it
    // is edited.
    expect(
      registry
        .list()
        .filter((command) => command.textKeys !== undefined)
        .map((command) => command.id),
    ).toEqual([
      "edit.delete",
      "edit.moveUp",
      "edit.moveDown",
      "edit.selectParent",
      "edit.selectChild",
      "edit.selectPreviousSibling",
      "edit.selectNextSibling",
    ]);
    expect(registry.get("edit.delete")?.label).toBe("Delete");
    // Cmd+Delete on a Mac, whose delete key is Backspace (decision of 23 Oct 2026): there it is the
    // shortcut shown, and Delete the extra one.
    expect(registry.get("edit.delete")?.extraShortcuts).toEqual([
      isMac() ? "Delete" : "Mod+Backspace",
    ]);
  });

  it("deletes with Backspace an element that has no text of its own, unless the layout is locked", () => {
    const registry = createCommandRegistry();
    const engine = createFakeEngine();
    const commands = registerCanvasCommands(registry, depsFor(engine));
    commands.setHasSelection(true);

    // A Heading: its text is emptied and edited.
    vi.mocked(engine.perform).mockReturnValue(true);
    registry.run("edit.clearText");
    expect(vi.mocked(engine.perform).mock.calls).toEqual([["clearText"]]);
    // A Section: no text of its own, so it goes, as Delete does it.
    vi.mocked(engine.perform)
      .mockClear()
      .mockImplementation((action) => action !== "clearText");
    registry.run("edit.clearText");
    expect(vi.mocked(engine.perform).mock.calls).toEqual([["clearText"], ["delete"]]);
    // Content mode keeps the layout (M3).
    vi.mocked(engine.perform).mockClear();
    commands.setLayoutLocked(true);
    registry.run("edit.clearText");

    expect(vi.mocked(engine.perform).mock.calls).toEqual([["clearText"]]);
  });

  it("runs the action on the engine after ending a text session", () => {
    const registry = createCommandRegistry();
    const engine = createFakeEngine();
    const beforeAction = vi.fn();
    const commands = registerCanvasCommands(registry, depsFor(engine, { beforeAction }));
    commands.setHasSelection(true);

    registry.run("edit.delete");

    expect(beforeAction).toHaveBeenCalledOnce();
    expect(engine.perform).toHaveBeenCalledWith("delete");
  });

  it("turns the edits of one element off while several are selected, the rest going to bulk (1.31)", () => {
    const registry = createCommandRegistry();
    const commands = registerCanvasCommands(registry, depsFor(createFakeEngine()));
    commands.setHasSelection(true);

    commands.setSeveral(true);
    const enabled = (id: CommandId) => registry.get(id)?.enabled;
    expect(
      [
        COMMAND_IDS.duplicate,
        COMMAND_IDS.delete,
        COMMAND_IDS.moveUp,
        COMMAND_IDS.editText,
        COMMAND_IDS.clearText,
      ].map(enabled),
    ).toEqual([true, true, true, false, false]);
    // Walking the page's tree selects from the one shown, ending the multi-selection.
    expect(enabled("edit.selectParent")).toBe(true);
    commands.setSeveral(false);
    expect(enabled(COMMAND_IDS.editText)).toBe(true);
  });

  it("gives duplicate, delete and the moves to `bulk` while several are selected (1.31)", () => {
    const registry = createCommandRegistry();
    const engine = createFakeEngine();
    const bulk = vi.fn();
    const commands = registerCanvasCommands(registry, depsFor(engine, { bulk }));
    commands.setHasSelection(true);

    commands.setSeveral(true);
    for (const id of [
      COMMAND_IDS.duplicate,
      COMMAND_IDS.delete,
      COMMAND_IDS.moveUp,
      COMMAND_IDS.moveDown,
    ]) {
      expect(registry.run(id)).toBe(true);
    }
    // Text is one element's.
    expect(registry.get("edit.editText")?.enabled).toBe(false);

    expect(bulk.mock.calls).toEqual([["duplicate"], ["delete"], ["moveUp"], ["moveDown"]]);
    expect(engine.perform).not.toHaveBeenCalled();
  });

  it("turns duplicate, delete and moves off while Content mode locks the layout (M3)", () => {
    const registry = createCommandRegistry();
    const engine = createFakeEngine();
    const commands = registerCanvasCommands(registry, depsFor(engine));
    commands.setHasSelection(true);

    commands.setLayoutLocked(true);
    const enabled = [
      COMMAND_IDS.duplicate,
      COMMAND_IDS.delete,
      COMMAND_IDS.moveUp,
      COMMAND_IDS.moveDown,
    ].map((id) => registry.get(id)?.enabled);
    expect(enabled).toEqual([false, false, false, false]);
    expect(registry.run("edit.selectNext")).toBe(true);
    // Moving the selection and editing text are no layout changes.
    expect(registry.run("edit.selectParent")).toBe(true);
    expect(registry.run("edit.editText")).toBe(true);
    expect(engine.perform).toHaveBeenCalledWith("editText");
    commands.setLayoutLocked(false);
    expect(registry.get("edit.delete")?.enabled).toBe(true);
  });

  it("enables the edits only while something is selected; selecting always works", () => {
    const registry = createCommandRegistry();
    const engine = createFakeEngine();
    const commands = registerCanvasCommands(registry, depsFor(engine));

    expect(registry.run("edit.duplicate")).toBe(false);
    expect(registry.run("edit.selectNext")).toBe(true);
    commands.setHasSelection(true);
    expect(registry.run("edit.duplicate")).toBe(true);
    commands.setHasSelection(false);
    expect(registry.get("edit.moveDown")?.enabled).toBe(false);

    commands.remove();
    expect(registry.list()).toEqual([]);
  });

  it("says why an edit is off, for the Edit menu and the Layers toolbar (#1010)", () => {
    const registry = createCommandRegistry();
    const engine = createFakeEngine();
    const commands = registerCanvasCommands(registry, depsFor(engine));
    const reason = (id: CommandId) => registry.get(id)?.disabledReason;

    expect(reason("edit.duplicate")).toBe("Nothing selected: select an element first.");
    expect(reason("edit.selectNext")).toBeUndefined();
    commands.setHasSelection(true);
    expect(reason("edit.duplicate")).toBeUndefined();
    commands.setLayoutLocked(true);
    expect(reason("edit.moveUp")).toBe(
      "The layout is locked in Content mode: switch to Design mode to change it.",
    );
    expect(reason("edit.editText")).toBeUndefined();
    // Several selected: text is off, asking for one (#2187).
    commands.setLayoutLocked(false);
    commands.setSeveral(true);
    expect(registry.get("edit.editText")?.enabled).toBe(false);
    expect(reason("edit.editText")).toBe("More than one selected: select just one first.");
    commands.setHasSelection(false);
    expect(reason("edit.editText")).toBe("Nothing selected: select an element first.");
  });
});
