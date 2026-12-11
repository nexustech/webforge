import { describe, expect, it, vi } from "vitest";
import { COMMAND_IDS, type CommandId } from "./command-ids.js";
import { createCommandRegistry } from "./commands.js";
import { createPreferencesStore } from "./preferences-store.js";
import { registerViewToggles } from "./view-toggles.js";

/** A window whose computer is dark or light as `dark` says, telling `listeners` as it changes. */
function computer(dark: boolean) {
  const listeners = new Set<() => void>();
  const query = {
    get matches() {
      return dark;
    },
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  };
  return {
    page: { matchMedia: () => query } as unknown as Pick<Window, "matchMedia">,
    turn(next: boolean) {
      dark = next;
      for (const listener of listeners) listener();
    },
  };
}

function setUp(dark = false) {
  const commands = createCommandRegistry({ mac: false });
  const register = vi.spyOn(commands, "register");
  const update = vi.spyOn(commands, "update");
  const preferences = createPreferencesStore();
  const shown = computer(dark);
  const remove = registerViewToggles(commands, preferences, shown.page);
  const label = (id: CommandId) => commands.get(id)?.label;
  return { commands, register, update, preferences, shown, remove, label };
}

describe("the View menu's toggles (#2007)", () => {
  it("registers each once, its label saying what it will do as the preferences change", async () => {
    const { commands, register, preferences, label } = setUp();
    expect(register).toHaveBeenCalledTimes(3);
    expect(label(COMMAND_IDS.editorMode)).toBe("Switch to Content Mode");
    expect(label(COMMAND_IDS.editorLevel)).toBe("Use Advanced Mode");

    await commands.run(COMMAND_IDS.editorMode);
    expect(preferences.getState().mode).toBe("content");
    expect(label(COMMAND_IDS.editorMode)).toBe("Switch to Design Mode");

    await commands.run(COMMAND_IDS.editorLevel);
    expect(preferences.getState().preferences.editorLevel).toBe("advanced");
    expect(label(COMMAND_IDS.editorLevel)).toBe("Use Simple Mode");
    // Relabelled, never registered again.
    expect(register).toHaveBeenCalledTimes(3);
  });

  it("follows the computer's appearance while the person does, and leaves it when run", async () => {
    const { commands, preferences, shown, label } = setUp(false);
    expect(preferences.getState().preferences.theme).toBe("system");
    expect(label(COMMAND_IDS.theme)).toBe("Use Dark Appearance");

    shown.turn(true);
    expect(label(COMMAND_IDS.theme)).toBe("Use Light Appearance");

    await commands.run(COMMAND_IDS.theme);
    expect(preferences.getState().preferences.theme).toBe("light");
    expect(label(COMMAND_IDS.theme)).toBe("Use Dark Appearance");
  });

  it("stops following once removed: a change then updates nothing", () => {
    const { commands, update, preferences, shown, remove } = setUp();
    remove();
    update.mockClear();

    preferences.changeMode("content");
    preferences.change({ editorLevel: "advanced" });
    shown.turn(true);

    expect(update).not.toHaveBeenCalled();
    expect(commands.get(COMMAND_IDS.theme)).toBeUndefined();
  });
});
