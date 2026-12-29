// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type EditorLevel, EditorLevelProvider } from "@webforge/editor-ui";
import { useEffect, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { AdvancedModeMark } from "./AdvancedModeMark.js";
import { CommandRegistryProvider } from "./command-context.js";
import { COMMAND_IDS } from "./command-ids.js";
import { createCommandRegistry } from "./commands.js";

afterEach(cleanup);

/**
 * The mark at `start`, with the View menu's command registered as App registers it, and a
 * function that changes the level as the View menu or Settings would.
 */
function renderMark(start: EditorLevel) {
  const registry = createCommandRegistry();
  let setLevel: (level: EditorLevel) => void = () => undefined;
  function Harness() {
    const [level, set] = useState(start);
    setLevel = set;
    useEffect(
      () =>
        registry.register({
          id: COMMAND_IDS.editorLevel,
          label: level === "simple" ? "Use Advanced Mode" : "Use Simple Mode",
          menu: "view",
          run: () => set((shown) => (shown === "simple" ? "advanced" : "simple")),
        }),
      [level],
    );
    return (
      <EditorLevelProvider level={level}>
        {/* The bar's Design | Content, which focus goes to once the mark has gone. */}
        <header data-slot="tool-row">
          <button type="button" data-slot="toggle-group-item" data-state="on">
            Design
          </button>
          <AdvancedModeMark />
        </header>
      </EditorLevelProvider>
    );
  }
  render(
    <CommandRegistryProvider registry={registry}>
      <Harness />
    </CommandRegistryProvider>,
  );
  return { change: (level: EditorLevel) => act(() => setLevel(level)) };
}

const mark = () => screen.getByRole("button", { name: "Advanced" });
const marks = () => screen.queryAllByRole("button", { name: "Advanced" });
/** The mark's status, by its name. */
const region = () => screen.getByRole("status", { name: "Editor mode" });

describe("AdvancedModeMark (UR-9, #1749)", () => {
  it("shows nothing in Simple mode, and says nothing until Advanced has been on", () => {
    renderMark("simple");
    expect(marks()).toEqual([]);
    // There already, so a screen reader hears what's put in it, and empty.
    expect(region().textContent).toBe("");
  });

  it("shows its icon named Advanced while it's on, described by what it adds", () => {
    renderMark("advanced");
    expect(mark().textContent).toBe("Advanced");
    // An icon button's size, the least a target may be (L4).
    expect(mark().className).toContain("size-7");
    const described = document.getElementById(mark().getAttribute("aria-describedby") ?? "");
    expect(described?.textContent).toContain("Advanced tab and Custom Code");
    expect(mark().getAttribute("aria-haspopup")).toBe("menu");
    expect(region().textContent).toBe("Advanced mode on");
  });

  it("offers Use Simple Mode in a menu, which turns it off and leaves focus beside it", async () => {
    renderMark("advanced");
    await userEvent.click(mark());
    // A press only opens the menu: the mode is as it was.
    expect(marks()).toHaveLength(1);
    await userEvent.click(screen.getByRole("menuitem", { name: "Use Simple Mode" }));

    expect(marks()).toEqual([]);
    expect(region().textContent).toBe("Simple mode on");
    await expect.poll(() => document.activeElement?.textContent).toBe("Design");
  });

  it("says the mode as it changes from the View menu or Settings, too", () => {
    const { change } = renderMark("simple");
    // The same region before and after each change: one a screen reader was already watching.
    const before = region();
    change("advanced");
    expect(region()).toBe(before);
    expect(region().textContent).toBe("Advanced mode on");
    expect(marks()).toHaveLength(1);
    change("simple");
    expect(region()).toBe(before);
    expect(region().textContent).toBe("Simple mode on");
    expect(marks()).toEqual([]);
  });

  it("goes back to the mark when its menu is closed without a choice", async () => {
    renderMark("advanced");
    await userEvent.click(mark());
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(marks()).toHaveLength(1);
    expect(region().textContent).toBe("Advanced mode on");
  });
});
