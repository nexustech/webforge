import { describe, expect, it } from "vitest";
import { COMMAND_IDS, type CommandId } from "./command-ids.js";
import type { MenuEntry } from "./commands.js";
import { entryId, inGroups, isOwnSubmenu, MENU_GROUPS } from "./menu-groups.js";

/** Entries for commands `ids`, in that (registration) order. */
const entries = (...ids: CommandId[]): MenuEntry[] =>
  ids.map((id) => ({ command: { id, label: id, run: () => undefined }, submenu: [] }));

/** The menu as text: its items' ids, "|" where a separator goes, a submenu's in brackets. */
const drawn = (grouped: ReturnType<typeof inGroups>) =>
  grouped.flatMap((entry) => {
    const { submenu, separated } = entry;
    const label = isOwnSubmenu(entry) ? entry.label : entry.command.label;
    const item =
      submenu.length === 0
        ? entryId(entry)
        : `${label} [${submenu.map((each) => each.label).join(", ")}]`;
    return separated ? ["|", item] : [item];
  });

describe("inGroups (#1016)", () => {
  it("puts Edit's items in its groups' order, a separator between groups", () => {
    const grouped = inGroups(
      "edit",
      entries(
        "edit.findReplace",
        "edit.copy",
        "edit.undo",
        "edit.cut",
        "edit.redo",
        "edit.moveUp",
        "edit.note",
      ),
    );

    expect(drawn(grouped)).toEqual([
      "edit.undo",
      "edit.redo",
      "|",
      "edit.cut",
      "edit.copy",
      "|",
      "edit.moveUp",
      "|",
      "edit.note",
      "|",
      "edit.findReplace",
    ]);
  });

  it("gathers Style's, Select's and Shared Section's commands in submenus, named without their word", () => {
    const grouped = inGroups(
      "edit",
      entries(
        "edit.renameSharedSection",
        "edit.selectSimilar",
        "edit.pasteStyle",
        "edit.undo",
        "edit.copyStyle",
        "edit.selectParent",
        "edit.saveSharedSection",
        "edit.pasteLinked",
      ),
    );

    expect(drawn(grouped)).toEqual([
      "edit.undo",
      "|",
      "Style [edit.copyStyle, edit.pasteStyle]",
      "Select [edit.selectParent, edit.selectSimilar]",
      "Shared Section [edit.saveSharedSection, Rename…, edit.pasteLinked]",
    ]);
    // A submenu of the menu's own is no command: it runs nothing, and is never off (#2002).
    const style = grouped[1];
    expect(style !== undefined && isOwnSubmenu(style)).toBe(true);
    expect(style).toMatchObject({ id: "menu.edit.style", label: "Style" });
    expect(style).not.toHaveProperty("command");
    // The command keeps its own name, for the command box.
    expect(grouped[3]?.submenu[1]).toMatchObject({ id: "edit.renameSharedSection" });
  });

  it("leaves out a submenu none of whose commands are registered", () => {
    expect(drawn(inGroups("edit", entries("edit.undo", "edit.selectChild")))).toEqual([
      "edit.undo",
      "|",
      "Select [edit.selectChild]",
    ]);
  });

  it("puts what its groups leave out last, in a group of its own, in registration order", () => {
    // Neither is in Edit's groups: the canvas's keys alone run them.
    const grouped = inGroups("edit", entries("edit.clearText", "edit.undo", "edit.selectNext"));
    expect(drawn(grouped)).toEqual(["edit.undo", "|", "edit.clearText", "edit.selectNext"]);
  });

  it("starts with no separator, whichever group comes first", () => {
    expect(drawn(inGroups("edit", entries("edit.note", "edit.resolveNote")))).toEqual([
      "edit.note",
      "edit.resolveNote",
    ]);
  });

  it("leaves the app menu, which has no groups, as it was registered, with no separators", () => {
    expect(drawn(inGroups("app", entries("app.settings", "app.aiApps")))).toEqual([
      "app.settings",
      "app.aiApps",
    ]);
  });

  it("groups Help: learning the app, when something's wrong, then about it (#1744)", () => {
    const grouped = inGroups(
      "help",
      entries(
        "help.open",
        "help.about",
        "help.shortcuts",
        "help.reportProblem",
        "help.licences",
        "help.tour",
        "help.openCrashReports",
        "help.diagnostics",
        "help.tryExample",
        "help.assistantExamples",
      ),
    );
    expect(drawn(grouped)).toEqual([
      "help.open",
      "help.shortcuts",
      "help.tour",
      "help.tryExample",
      "help.assistantExamples",
      "|",
      "help.reportProblem",
      "help.diagnostics",
      "help.openCrashReports",
      "|",
      "help.licences",
      "help.about",
    ]);
  });
});

describe("MENU_GROUPS (#1016)", () => {
  it("groups every menu, seven items at most before a separator (#1165, #1744)", () => {
    for (const menu of ["file", "edit", "view", "site", "help"] as const) {
      const groups = MENU_GROUPS[menu];
      expect(groups.length, menu).toBeGreaterThan(1);
      for (const group of groups) expect(group.length, menu).toBeLessThanOrEqual(7);
    }
    // Version History and Site Check under Site, Undo History under View, each from a menu.
    expect(MENU_GROUPS.site.flat()).toEqual(
      expect.arrayContaining([COMMAND_IDS.siteCheck, COMMAND_IDS.versionHistory]),
    );
    expect(MENU_GROUPS.view.flat()).toContain(COMMAND_IDS.undoHistory);
  });
});
