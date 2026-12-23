// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TooltipProvider } from "@webforge/editor-ui";
import { reason } from "@webforge/i18n";
import { afterEach, describe, expect, it } from "vitest";
import { undoEntry } from "../editor/undo-entry.js";
import { sessionWith } from "../testing/fixtures.js";
import { CommandRegistryProvider } from "./command-context.js";
import { COMMAND_IDS } from "./command-ids.js";
import { availability, createCommandRegistry } from "./commands.js";
import { UndoStepsMenu } from "./UndoStepsMenu.js";

afterEach(cleanup);

/** A site with `count` steps ("Step 1" first), Undo registered as the editor registers it. */
function setUp(count: number) {
  const session = sessionWith();
  for (let step = 1; step <= count; step++) {
    session.edit("props", `Step ${step}`, (draft) => {
      draft.settings.general.name = `Name ${step}`;
    });
  }
  const registry = createCommandRegistry();
  registry.register({
    id: COMMAND_IDS.undo,
    label: "Undo",
    ...availability(
      session.history.state.getState().canUndo ? undefined : reason("editor.undo.none"),
    ),
    run: () => {
      session.history.undo();
    },
  });
  session.history.state.subscribe((state) =>
    registry.update(
      COMMAND_IDS.undo,
      availability(state.canUndo ? undefined : reason("editor.undo.none")),
    ),
  );
  render(
    <CommandRegistryProvider registry={registry}>
      <TooltipProvider>
        <UndoStepsMenu
          state={session.history.state}
          undoTo={(entryId) => undoEntry(session.history, entryId)}
        />
      </TooltipProvider>
    </CommandRegistryProvider>,
  );
  const arrow = () => screen.getByRole("button", { name: "Undo several steps" });
  const items = () => screen.getAllByRole("menuitem").map((item) => item.textContent);
  return { session, arrow, items };
}

describe("UndoStepsMenu (UX-16)", () => {
  it("lists the latest steps that can be undone, newest first, ten at most", async () => {
    const { session, arrow, items } = setUp(12);
    act(() => {
      session.history.undo();
    });

    await userEvent.click(arrow());

    expect(items()).toHaveLength(10);
    // Step 12 was undone: it can be redone, not undone again.
    expect(items()[0]).toBe("Step 11, Undoes this step");
    expect(items()[2]).toBe("Step 9, Undoes 3 steps");
    expect(items().at(-1)).toBe("Step 2, Undoes 10 steps");
  });

  it("undoes the step chosen and every later one, so Redo brings them back", async () => {
    const { session, arrow } = setUp(4);
    const name = () => session.history.document.getState().settings.general.name;

    await userEvent.click(arrow());
    await userEvent.click(screen.getByRole("menuitem", { name: /^Step 2/ }));

    expect(name()).toBe("Name 1");
    expect(session.history.state.getState().cursor).toBe(1);
    // Nothing recorded: the steps undone are there to redo.
    expect(session.history.entries()).toHaveLength(4);
    act(() => {
      session.history.redo();
    });
    expect(name()).toBe("Name 2");
  });

  it("says how many steps go together", async () => {
    const { arrow } = setUp(3);

    await userEvent.click(arrow());
    expect(screen.getByText("Undoes the step you choose and every later one.")).toBeTruthy();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}");

    expect(screen.getByText("Undoes 3 steps", { selector: "p" })).toBeTruthy();
  });

  it("shows a step cut short whole in a tooltip as the arrow keys reach it (#2708)", async () => {
    const { arrow } = setUp(2);

    await userEvent.click(arrow());
    // The newest step's label cut at the menu's width: a layout happy-dom doesn't draw.
    const label = screen.getByText("Step 2");
    Object.defineProperty(label, "scrollWidth", { configurable: true, value: 400 });
    Object.defineProperty(label, "clientWidth", { configurable: true, value: 200 });
    await userEvent.keyboard("{ArrowDown}");

    expect(document.activeElement?.textContent).toMatch(/^Step 2/);
    expect((await screen.findByRole("tooltip")).textContent).toBe("Step 2");
    // One that fits has none.
    await userEvent.keyboard("{ArrowDown}");
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("is off with nothing to undo", () => {
    const { arrow } = setUp(0);

    // Off, saying why, and still in the keyboard's reach (#2187).
    expect(arrow().getAttribute("aria-disabled")).toBe("true");
  });
});
