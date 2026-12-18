import { describe, expect, expectTypeOf, it } from "vitest";
import { testCommandId } from "../testing/command-ids.js";
import type { CommandButtonProps } from "./CommandButton.js";
import type { useCommand } from "./command-context.js";
import { COMMAND_IDS, type CommandId, isCommandId } from "./command-ids.js";
import { createCommandRegistry, withShortcut } from "./commands.js";
import type { MENU_GROUPS } from "./menu-groups.js";
import type { COMMAND_SHORTCUTS } from "./shortcut-standard.js";

// Every command's id is a constant (#2002): a misspelt one doesn't compile, wherever an id is
// taken. The `@ts-expect-error` lines fail the type check if the error ever goes away.

/** Never called: it only has to compile, or not. */
function misspelt() {
  const registry = createCommandRegistry();
  // @ts-expect-error: no command has this id.
  registry.register({ id: "edit.cutt", label: "Cut", run: () => undefined });
  // @ts-expect-error: no command has this id.
  registry.run("site.exprot");
  // @ts-expect-error: no command has this id.
  registry.update("help.abuot", { enabled: true });
  // @ts-expect-error: no command has this id.
  registry.get("view.zoomIt");
  // @ts-expect-error: no command has this id.
  withShortcut("Cut", "edit.cutt");
  // @ts-expect-error: no command has this id.
  const hook: Parameters<typeof useCommand>[0] = "edit.copyy";
  // @ts-expect-error: no command has this id.
  const button: CommandButtonProps["commandId"] = "site.exprot";
  // @ts-expect-error: a menu's group lists commands by their ids.
  const item: (typeof MENU_GROUPS)["edit"][number][number] = "edit.cutt";
  // @ts-expect-error: the shortcut standard is keyed by commands' ids.
  const keys: typeof COMMAND_SHORTCUTS = { "edit.cutt": { group: "edit", keys: ["Mod+X"] } };
  // @ts-expect-error: a family's id has something after its name.
  registry.run("page.goto");
  return [item, keys, hook, button];
}

describe("command ids (#2002)", () => {
  it("takes the constants and a family's made ids, and nothing else", () => {
    expectTypeOf(COMMAND_IDS.cut).toEqualTypeOf<"edit.cut">();
    expectTypeOf<"page.goto.home000000000000">().toExtend<CommandId>();
    expectTypeOf<`site.openRecent.${string}`>().toExtend<CommandId>();
    expectTypeOf<string>().not.toExtend<CommandId>();
    expectTypeOf<"menu.edit.style">().not.toExtend<CommandId>();
    expectTypeOf(misspelt).toBeFunction();
  });

  it("tells a command's id from other text", () => {
    expect(isCommandId(COMMAND_IDS.cut)).toBe(true);
    expect(isCommandId("page.goto.home000000000000")).toBe(true);
    expect(isCommandId("add.item.Hero")).toBe(true);
    // A family's name alone, or with nothing after its dot, isn't one of its ids.
    expect(isCommandId("page.goto.")).toBe(false);
    expect(isCommandId("page.goto")).toBe(false);
    // Edit › Style's own submenu, and text that names nothing.
    expect(isCommandId("menu.edit.style")).toBe(false);
    expect(isCommandId("edit.cutt")).toBe(false);
    expect(isCommandId(testCommandId("missing"))).toBe(false);
  });

  it("names every command once", () => {
    const ids = Object.values(COMMAND_IDS);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
