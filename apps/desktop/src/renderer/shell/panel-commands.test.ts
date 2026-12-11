import { describe, expect, it, vi } from "vitest";
import { COMMAND_IDS } from "./command-ids.js";
import { createCommandRegistry } from "./commands.js";
import { createPanelControls, registerPanelCommands } from "./panel-commands.js";

function setUp() {
  const commands = createCommandRegistry({ mac: false });
  const update = vi.spyOn(commands, "update");
  const controls = createPanelControls();
  const remove = registerPanelCommands(commands, controls);
  return { commands, update, controls, remove };
}

describe("the panel commands (#2007)", () => {
  it("ask the layout attached, and nothing once it's gone", async () => {
    const { commands, controls } = setUp();
    const actions = { toggle: vi.fn(), reset: vi.fn() };
    const detach = controls.attach(actions);

    await commands.run(COMMAND_IDS.toggleLeftPanels);
    await commands.run(COMMAND_IDS.toggleDrawer);
    await commands.run(COMMAND_IDS.resetPanels);
    expect(actions.toggle.mock.calls).toEqual([["left"], ["drawer"]]);
    expect(actions.reset).toHaveBeenCalledOnce();

    // A layout drawn again attaches before the one it replaces detaches (StrictMode).
    const again = { toggle: vi.fn(), reset: vi.fn() };
    controls.attach(again);
    detach();
    await commands.run(COMMAND_IDS.toggleRightPanels);
    expect(again.toggle).toHaveBeenCalledWith("right");
  });

  it("tick what the layout shows, and are off for a column with no panels", () => {
    const { commands, controls } = setUp();
    expect(commands.get(COMMAND_IDS.toggleDrawer)?.checked).toBe(false);

    controls.show({
      shown: { left: false, right: true, drawer: true },
      filled: { left: true, right: false },
    });
    expect(commands.get(COMMAND_IDS.toggleLeftPanels)?.checked).toBe(false);
    expect(commands.get(COMMAND_IDS.toggleDrawer)?.checked).toBe(true);
    const right = commands.get(COMMAND_IDS.toggleRightPanels);
    expect(right?.enabled).toBe(false);
    expect(String(right?.disabledReason)).toBe("No panels on this side.");
    expect(commands.get(COMMAND_IDS.toggleLeftPanels)?.enabled).not.toBe(false);
  });

  it("stop following once removed: what the layout shows then updates nothing", () => {
    const { commands, update, controls, remove } = setUp();
    remove();
    update.mockClear();
    controls.show({
      shown: { left: false, right: false, drawer: true },
      filled: { left: false, right: false },
    });
    expect(update).not.toHaveBeenCalled();
    expect(commands.list()).toEqual([]);
  });
});
