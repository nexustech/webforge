// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ResizablePanelHandle, TooltipProvider } from "@webforge/editor-ui";
import { ArchiveRestoreIcon, HistoryIcon, SquarePlusIcon } from "lucide-react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommandRegistryProvider } from "./command-context.js";
import { COMMAND_IDS } from "./command-ids.js";
import { type CommandRegistry, createCommandRegistry } from "./commands.js";
import { PanelRegistryProvider } from "./panel-context.js";
import { createPanelRegistry, type PanelRegistry } from "./panels.js";
import { expandTo, PANEL_GROUPS, panelTab, ShellLayout } from "./ShellLayout.js";

/** The window's width, as the layout reads it (`window.innerWidth`). */
function windowWidth(width: number): void {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
}

// A wide window, unless a test says otherwise: below 1100 px the side columns take turns (#1166).
beforeEach(() => windowWidth(1440));
afterEach(() => cleanup());

/** The bottom panel's part, shown or not: collapsed, it's hidden, so it has no role to find. */
function bottomPanel(): HTMLElement {
  const section = document.querySelector<HTMLElement>('section[aria-label="Bottom panel"]');
  if (section === null) throw new Error("No bottom panel");
  return section;
}

/** A panel in each column, as once 1.13 (Add) and 1.14 (Edit) have contributed theirs. */
function fillColumns(panels: PanelRegistry): void {
  panels.register({ id: "add", slot: "left.top", title: "Add", component: () => <p>Add</p> });
  panels.register({ id: "edit", slot: "right.top", title: "Edit", component: () => <p>Edit</p> });
}

function renderLayout({
  editorLevel = "simple" as const,
  layout = {},
  onLayoutChange = vi.fn(),
  filled = true,
}: {
  editorLevel?: "simple" | "advanced";
  layout?: Record<string, Record<string, number>>;
  onLayoutChange?: (groupId: string, layout: Record<string, number>) => void;
  filled?: boolean;
} = {}) {
  const commands: CommandRegistry = createCommandRegistry();
  const panels: PanelRegistry = createPanelRegistry();
  if (filled) {
    fillColumns(panels);
  }
  // As App has it: tooltips show at once here, so a test needn't wait for them.
  const result = render(
    <TooltipProvider delayDuration={0}>
      <CommandRegistryProvider registry={commands}>
        <PanelRegistryProvider registry={panels}>
          <ShellLayout
            center={<p>Canvas</p>}
            layout={layout}
            onLayoutChange={onLayoutChange}
            editorLevel={editorLevel}
          />
        </PanelRegistryProvider>
      </CommandRegistryProvider>
    </TooltipProvider>,
  );
  return { commands, panels, ...result };
}

describe("ShellLayout", () => {
  it("finds the search again when the shown panel comes back, its column emptied meanwhile (#425 review)", async () => {
    const { panels } = renderLayout({ filled: false });
    const layers = {
      id: "layers",
      slot: "left.top" as const,
      title: "Layers",
      component: () => <input type="search" aria-label="Find a layer" />,
    };
    let remove: () => void = () => undefined;
    act(() => {
      remove = panels.register(layers);
    });
    const left = () => within(screen.getByRole("region", { name: "Left panels" }));
    expect(await left().findByRole("button", { name: "Search Layers" })).toBeDefined();

    act(() => remove());
    act(() => {
      panels.register(layers);
    });
    await userEvent.setup().click(await left().findByRole("button", { name: "Search Layers" }));
    expect(document.activeElement).toBe(left().getByRole("searchbox", { name: "Find a layer" }));
  });

  it("shows the magnifier only while the panel has a search, as the Edit panel's comes with a selection (#421 review)", async () => {
    const { panels } = renderLayout({ filled: false });
    function Edit() {
      const [selected, setSelected] = useState(false);
      return selected ? (
        <input type="search" aria-label="Search options" />
      ) : (
        <button type="button" onClick={() => setSelected(true)}>
          Select
        </button>
      );
    }
    act(() => {
      panels.register({ id: "edit", slot: "right.top", title: "Edit", component: Edit });
    });
    const right = within(screen.getByRole("region", { name: "Right panels" }));
    expect(right.queryByRole("button", { name: "Search Edit" })).toBeNull();

    await userEvent.setup().click(right.getByRole("button", { name: "Select" }));
    await userEvent.setup().click(await right.findByRole("button", { name: "Search Edit" }));
    expect(document.activeElement).toBe(right.getByRole("searchbox", { name: "Search options" }));
  });

  it("focuses the shown panel's search from its tab strip's magnifier (LF-5)", async () => {
    const { panels } = renderLayout({ filled: false });
    act(() => {
      panels.register({
        id: "layers",
        slot: "left.top",
        title: "Layers",
        component: () => <input type="search" aria-label="Find a layer" />,
      });
      panels.register({ id: "pages", slot: "left.top", title: "Pages", component: () => null });
    });
    const left = within(screen.getByRole("region", { name: "Left panels" }));
    const user = userEvent.setup();

    await user.click(left.getByRole("button", { name: "Search Layers" }));
    expect(document.activeElement).toBe(left.getByRole("searchbox", { name: "Find a layer" }));

    // A panel with no search has no magnifier.
    await user.click(left.getByRole("tab", { name: "Pages" }));
    expect(left.queryByRole("button", { name: /^Search/ })).toBeNull();
  });

  it("shows a panel that throws as a fallback in its tab; the rest keeps working (R3)", async () => {
    // React reports the caught error on the console; in the app, the root reports it instead.
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let broken = true;
    const { panels } = renderLayout();
    act(() => {
      panels.register({
        id: "layers",
        slot: "left.top",
        title: "Layers",
        component: () => {
          if (broken) throw new Error("Rosa's Bakery");
          return <p>Layers</p>;
        },
      });
    });
    const left = within(screen.getByRole("region", { name: "Left panels" }));
    await userEvent.setup().click(left.getByRole("tab", { name: "Layers" }));

    expect(left.getByRole("alert").textContent).toBe(
      "Something went wrong in this panel. Your work is saved.Reload Panel",
    );
    expect(screen.getByText("Canvas")).toBeTruthy();
    expect(
      within(screen.getByRole("region", { name: "Right panels" })).getByText("Edit", {
        selector: "p",
      }),
    ).toBeTruthy();
    broken = false;
    await userEvent.setup().click(left.getByRole("button", { name: "Reload Panel" }));
    expect(left.getByText("Layers", { selector: "p" })).toBeTruthy();
    // Its neighbour in the column was never touched.
    await userEvent.setup().click(left.getByRole("tab", { name: "Add" }));
    expect(left.getByText("Add", { selector: "p" })).toBeTruthy();
    log.mockRestore();
  });

  it("shows the canvas's fallback when it throws, and keeps the panels (R3)", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    function BrokenCanvas(): never {
      throw new Error("Rosa's Bakery");
    }
    render(
      <CommandRegistryProvider registry={createCommandRegistry()}>
        <PanelRegistryProvider
          registry={(() => {
            const panels = createPanelRegistry();
            fillColumns(panels);
            return panels;
          })()}
        >
          <ShellLayout
            center={<BrokenCanvas />}
            layout={{}}
            onLayoutChange={vi.fn()}
            editorLevel="simple"
          />
        </PanelRegistryProvider>
      </CommandRegistryProvider>,
    );

    expect(screen.getByRole("alert").textContent).toContain(
      "Something went wrong showing this page",
    );
    expect(screen.getByRole("button", { name: "Reload Page" })).toBeTruthy();
    expect(
      within(screen.getByRole("region", { name: "Left panels" })).getByText("Add", {
        selector: "p",
      }),
    ).toBeTruthy();
    log.mockRestore();
  });

  it("puts the canvas in the middle, panels around it and an empty state in the drawer", () => {
    renderLayout();

    expect(screen.getByText("Canvas")).toBeTruthy();
    expect(
      within(screen.getByRole("region", { name: "Left panels" })).getByText("Add", {
        selector: "p",
      }),
    ).toBeTruthy();
    // Collapsed at first: kept, hidden, with its bar where it was (#1412).
    expect(within(bottomPanel()).getByText("Nothing here yet")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Bottom panel" })).toBeNull();
    expect(screen.getByRole("navigation", { name: "Bottom panel, collapsed" })).toBeTruthy();
  });

  describe("the panels' own buttons that collapse and expand them (#1412)", () => {
    /** The tooltip `control` shows on the keyboard's focus. */
    async function tooltipOf(control: HTMLElement): Promise<string | null> {
      await act(async () => {
        control.focus();
      });
      await screen.findByRole("tooltip");
      return document.querySelector('[data-slot="tooltip-content"]')?.textContent ?? null;
    }

    it("folds each side column from a button at its tabs' outer end, as the title bar's does", async () => {
      const { commands } = renderLayout();
      const run = vi.spyOn(commands, "run");
      const user = userEvent.setup();

      for (const [column, name, command] of [
        ["Left panels", "Hide Left Panels", COMMAND_IDS.toggleLeftPanels],
        ["Right panels", "Hide Right Panels", COMMAND_IDS.toggleRightPanels],
      ] as const) {
        const region = within(screen.getByRole("region", { name: column }));
        await user.click(region.getByRole("button", { name }));
        expect(run).toHaveBeenLastCalledWith(command);
      }

      // The left column's after its tabs, the right column's before them: on the side each folds.
      const after = (button: HTMLElement, tabs: HTMLElement) =>
        (tabs.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      const left = within(screen.getByRole("region", { name: "Left panels" }));
      const right = within(screen.getByRole("region", { name: "Right panels" }));
      expect(
        after(left.getByRole("button", { name: "Hide Left Panels" }), left.getByRole("tablist")),
      ).toBe(true);
      expect(
        after(right.getByRole("button", { name: "Hide Right Panels" }), right.getByRole("tablist")),
      ).toBe(false);
    });

    it("shows the command's shortcut from the standard in each button's tooltip", async () => {
      renderLayout();

      expect(await tooltipOf(screen.getByRole("button", { name: "Hide Left Panels" }))).toBe(
        "Hide Left Panels (Ctrl+Alt+B)",
      );
      expect(await tooltipOf(screen.getByRole("button", { name: "Hide Right Panels" }))).toBe(
        "Hide Right Panels (Ctrl+Alt+Shift+B)",
      );
      expect(await tooltipOf(screen.getByRole("button", { name: "Show Bottom Panel" }))).toBe(
        "Show Bottom Panel (Ctrl+J)",
      );
    });

    it("opens a collapsed side column from the button at the top of its strip", async () => {
      const width = (36 / window.innerWidth) * 100;
      const { commands } = renderLayout({
        layout: { [PANEL_GROUPS.columns]: { left: width, center: 100 - width - 20, right: 20 } },
      });
      const run = vi.spyOn(commands, "run");
      const strip = within(screen.getByRole("navigation", { name: "Left panels, collapsed" }));

      // First, above the panels' own icons, which still open the column at their panel.
      expect(
        strip.getAllByRole("button").map((button) => button.getAttribute("aria-label")),
      ).toEqual(["Show Left Panels", "Add"]);
      expect(await tooltipOf(strip.getByRole("button", { name: "Show Left Panels" }))).toBe(
        "Show Left Panels (Ctrl+Alt+B)",
      );
      await userEvent.setup().click(strip.getByRole("button", { name: "Show Left Panels" }));
      expect(run).toHaveBeenLastCalledWith(COMMAND_IDS.toggleLeftPanels);
    });

    it("names each panel's tab for the strip's panel buttons to focus as they open a column (#1742)", () => {
      // The opening itself, and the focus it moves, are in e2e/app/small-window.spec.ts: the panels'
      // library opens no column here. The strip's button went with its strip, leaving the focus on
      // the page (#1166); it asks for the tab this finds.
      renderLayout();
      const left = within(screen.getByRole("region", { name: "Left panels" }));
      const right = within(screen.getByRole("region", { name: "Right panels" }));

      // The left column's and the right's.
      expect(document.querySelector(panelTab("add"))).toBe(left.getByRole("tab", { name: "Add" }));
      expect(document.querySelector(panelTab("edit"))).toBe(
        right.getByRole("tab", { name: "Edit" }),
      );
    });

    it("leaves a collapsed bottom panel a bar that opens it, and folds an open one from its tabs", async () => {
      const { commands, panels } = renderLayout();
      const run = vi.spyOn(commands, "run");
      act(() => {
        panels.register({
          id: "check",
          slot: "drawer",
          title: "Site Check",
          component: () => null,
        });
      });

      const bar = within(screen.getByRole("navigation", { name: "Bottom panel, collapsed" }));
      await userEvent.setup().click(bar.getByRole("button", { name: "Show Bottom Panel" }));
      expect(run).toHaveBeenLastCalledWith(COMMAND_IDS.toggleDrawer);

      // Its own folding button, at the end of its tabs, kept with it while it's collapsed.
      const drawer = within(bottomPanel());
      act(() => {
        drawer.getByRole("button", { name: "Hide Bottom Panel", hidden: true }).click();
      });
      expect(run).toHaveBeenLastCalledWith(COMMAND_IDS.toggleDrawer);
    });

    it("shows the bottom panel at once when one of its panels is asked for, so it can take the focus", () => {
      const { panels } = renderLayout();
      act(() => {
        panels.register({
          id: "find",
          slot: "drawer",
          title: "Find and Replace",
          component: () => <input aria-label="Find" />,
        });
      });
      expect(bottomPanel().hidden).toBe(true);

      // Before the panel library next measures it, as Find and Replace focuses its field then.
      let focused = false;
      act(() => {
        panels.show("find");
        const field = within(bottomPanel()).getByRole("textbox", { name: "Find" });
        field.focus();
        focused = document.activeElement === field;
      });
      expect(bottomPanel().hidden).toBe(false);
      expect(focused).toBe(true);
      expect(screen.queryByRole("navigation", { name: "Bottom panel, collapsed" })).toBeNull();
    });

    it("shows and hides the bottom panel at once from its command, so what's in it can be read", () => {
      const { commands } = renderLayout();
      expect(bottomPanel().hidden).toBe(true);
      act(() => {
        commands.run(COMMAND_IDS.toggleDrawer);
        expect(bottomPanel().hidden).toBe(false);
      });
      act(() => {
        commands.run(COMMAND_IDS.toggleDrawer);
        expect(bottomPanel().hidden).toBe(true);
      });
      expect(screen.getByRole("navigation", { name: "Bottom panel, collapsed" })).toBeTruthy();
    });
  });

  it("shows a column only once one of its slots has a panel", () => {
    const { panels, commands } = renderLayout({ filled: false });

    expect(screen.queryByRole("region", { name: "Left panels" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Right panels" })).toBeNull();
    expect(commands.get(COMMAND_IDS.toggleLeftPanels)?.enabled).toBe(false);

    act(() => {
      panels.register({
        id: "history",
        slot: "left.bottom",
        title: "Undo History",
        component: () => null,
      });
    });

    expect(screen.getByRole("region", { name: "Left panels" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Right panels" })).toBeNull();
    expect(commands.get(COMMAND_IDS.toggleLeftPanels)?.enabled).toBe(true);
    expect(commands.get(COMMAND_IDS.toggleRightPanels)?.enabled).toBe(false);
  });

  it("saves nothing on its own: only the person's resizing is remembered", () => {
    const onLayoutChange = vi.fn();
    const { panels } = renderLayout({ filled: false, onLayoutChange });

    act(() => {
      panels.register({ id: "add", slot: "left.top", title: "Add", component: () => null });
    });

    expect(onLayoutChange).not.toHaveBeenCalled();
  });

  it("gives columns that appear after the first render their remembered sizes", async () => {
    const { panels } = renderLayout({
      filled: false,
      layout: { [PANEL_GROUPS.columns]: { left: 30, center: 45, right: 25 } },
    });
    const flexOf = (id: string) =>
      document.querySelector<HTMLElement>(`[data-panel][id="${id}"]`)?.style.flexGrow;

    await act(async () => {
      fillColumns(panels);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    expect(flexOf("left")).toBe("30");
    expect(flexOf("right")).toBe("25");
  });

  it("shows a slot's panels as tabs, and Advanced-only ones only in Advanced mode", async () => {
    const { panels, rerender, commands } = renderLayout({ filled: false });
    act(() => {
      panels.register({
        id: "history",
        slot: "left.bottom",
        title: "Undo History",
        component: () => <p>Steps</p>,
      });
      panels.register({
        id: "layers",
        slot: "left.bottom",
        title: "Layers",
        advancedOnly: true,
        order: -1,
        component: () => <p>Tree</p>,
      });
    });

    const left = screen.getByRole("region", { name: "Left panels" });
    expect(
      within(left)
        .getAllByRole("tab")
        .map((tab) => tab.textContent),
    ).toEqual(["Undo History"]);
    expect(within(left).getByText("Steps")).toBeTruthy();

    rerender(
      <CommandRegistryProvider registry={commands}>
        <PanelRegistryProvider registry={panels}>
          <ShellLayout center={null} layout={{}} onLayoutChange={vi.fn()} editorLevel="advanced" />
        </PanelRegistryProvider>
      </CommandRegistryProvider>,
    );
    const tabs = within(screen.getByRole("region", { name: "Left panels" })).getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual(["Layers", "Undo History"]);
    await userEvent.click(tabs[1] as HTMLElement);
    expect(screen.getByText("Steps")).toBeTruthy();
  });

  it("shows one panel of a column at a time: the top slot's tabs, then the bottom slot's", async () => {
    const { panels } = renderLayout();
    act(() => {
      panels.register({
        id: "site",
        slot: "right.bottom",
        title: "Site",
        component: () => <p>Pages</p>,
      });
    });

    const right = screen.getByRole("region", { name: "Right panels" });
    const tabs = within(right).getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual(["Edit", "Site"]);
    expect(within(right).getByText("Edit", { selector: "p" })).toBeTruthy();
    expect(within(right).queryByText("Pages")).toBeNull();

    await userEvent.click(tabs[1] as HTMLElement);

    expect(within(right).getByText("Pages")).toBeTruthy();
    expect(within(right).queryByText("Edit", { selector: "p" })).toBeNull();

    // The chosen tab stays while panels come and go.
    act(() => {
      panels.register({ id: "theme", slot: "right.top", title: "Theme", component: () => null });
    });
    expect(within(right).getByText("Pages")).toBeTruthy();
  });

  it("brings a panel asked for to the front of its column", () => {
    const { panels } = renderLayout();
    act(() => {
      panels.register({
        id: "history",
        slot: "left.bottom",
        title: "Undo History",
        component: () => <p>Steps</p>,
      });
    });
    const left = screen.getByRole("region", { name: "Left panels" });
    act(() => panels.show("history"));
    expect(within(left).getByText("Steps")).toBeTruthy();

    // A panel of another column, or none, changes nothing here.
    act(() => panels.show("edit"));
    act(() => panels.show("nothing"));
    expect(within(left).getByText("Steps")).toBeTruthy();
    act(() => panels.show("add"));
    expect(within(left).getByText("Add", { selector: "p" })).toBeTruthy();
  });

  describe("the left column's lower pane (ADR 0011)", () => {
    /** Add and Undo History as tabs, and Layers under them. */
    function leftColumn(panels: PanelRegistry) {
      act(() => {
        panels.register({
          id: "history",
          slot: "left.bottom",
          title: "Undo History",
          component: () => <p>Steps</p>,
        });
        panels.register({
          id: "layers",
          slot: "left.lower",
          title: "Layers",
          component: () => <p>Tree</p>,
        });
      });
      return within(screen.getByRole("region", { name: "Left panels" }));
    }
    const flexOf = (id: string) =>
      document.querySelector<HTMLElement>(`[data-panel][id="${id}"]`)?.style.flexGrow;

    it("shows Layers under the tabs, at the same time, in Simple mode, 60/40 at first", async () => {
      const { panels } = renderLayout();
      const left = leftColumn(panels);

      expect(left.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
        "Add",
        "Undo History",
        "Layers",
      ]);
      expect(left.getByText("Add", { selector: "p" })).toBeTruthy();
      expect(left.getByText("Tree")).toBeTruthy();
      await userEvent.setup().click(left.getByRole("tab", { name: "Undo History" }));
      expect(left.getByText("Steps")).toBeTruthy();
      expect(left.getByText("Tree")).toBeTruthy();
      expect(screen.getByRole("separator", { name: "Resize Layers" })).toBeTruthy();
      await act(async () => new Promise<number>((resolve) => requestAnimationFrame(resolve)));
      expect(flexOf("lower")).toBe("40");
    });

    // Reset Panels' 60/40 needs real sizes to apply: e2e/app/layers-always.spec.ts checks it.
    it("starts from the remembered split, without saving it again", async () => {
      const onLayoutChange = vi.fn();
      const { panels } = renderLayout({
        layout: { [PANEL_GROUPS.left]: { tabs: 75, lower: 25 } },
        onLayoutChange,
      });
      leftColumn(panels);
      await act(async () => new Promise<number>((resolve) => requestAnimationFrame(resolve)));
      expect(flexOf("lower")).toBe("25");
      expect(onLayoutChange).not.toHaveBeenCalledWith(PANEL_GROUPS.left, expect.anything());
    });

    it("keeps the left column one tab set while nothing is in the lower pane", () => {
      renderLayout();

      expect(document.querySelector('[data-panel][id="lower"]')).toBeNull();
      expect(screen.queryByRole("separator", { name: "Resize Layers" })).toBeNull();
    });
  });

  it("labels its splitters so they can be found and moved with the keyboard", () => {
    renderLayout();

    for (const name of [
      "Resize the left panels",
      "Resize the right panels",
      "Resize the bottom panel",
    ]) {
      expect(screen.getByRole("separator", { name })).toBeTruthy();
    }
  });

  it("offers the panel toggles and Reset Panels in the View menu", () => {
    const { commands, unmount } = renderLayout();

    for (const id of [
      COMMAND_IDS.toggleLeftPanels,
      COMMAND_IDS.toggleRightPanels,
      COMMAND_IDS.toggleDrawer,
      COMMAND_IDS.resetPanels,
    ]) {
      expect(commands.get(id)?.menu).toBe("view");
      expect(() => act(() => void commands.run(id))).not.toThrow();
    }
    unmount();
    expect(commands.list()).toEqual([]);
  });

  it("starts a column left collapsed as its strip of panel icons, not its squeezed tabs", () => {
    // 2% of the window: the 36 px strip, as saved when the column was collapsed.
    const width = (36 / window.innerWidth) * 100;
    renderLayout({
      layout: { [PANEL_GROUPS.columns]: { left: width, center: 100 - width - 20, right: 20 } },
    });

    expect(screen.getByRole("navigation", { name: "Left panels, collapsed" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Left panels" })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Right panels, collapsed" })).toBeNull();
  });

  describe("a saved layout in a narrow window (#1742)", () => {
    const leftStrip = () => screen.queryByRole("navigation", { name: "Left panels, collapsed" });

    it("starts with the left column as its strip when both were left open, saving nothing", () => {
      windowWidth(960);
      const onLayoutChange = vi.fn();
      renderLayout({
        layout: { [PANEL_GROUPS.columns]: { left: 30, center: 40, right: 30 } },
        onLayoutChange,
      });

      expect(leftStrip()).toBeTruthy();
      expect(screen.getByRole("region", { name: "Right panels" })).toBeTruthy();
      expect(onLayoutChange).not.toHaveBeenCalledWith(PANEL_GROUPS.columns, expect.anything());
    });

    // A resize folding and opening columns, a drag across the line and the keyboard's focus are in
    // e2e/app/small-window.spec.ts: the panels' library lays nothing out here.
  });

  it("starts from the remembered sizes and doesn't save them again unchanged", () => {
    const onLayoutChange = vi.fn();
    renderLayout({
      layout: { [PANEL_GROUPS.center]: { canvas: 70, drawer: 30 } },
      onLayoutChange,
    });

    const canvas = document.querySelector('[data-panel][id="canvas"]');
    expect(canvas?.getAttribute("style") ?? "").toContain("70");
    expect(onLayoutChange).not.toHaveBeenCalledWith(PANEL_GROUPS.center, expect.anything());
  });

  describe("the left column's tabs: icons, with tooltips (#898)", () => {
    /** Add, Undo History and Version History as their areas register them: icons and purposes. */
    function leftPanels() {
      const rendered = renderLayout({ filled: false });
      act(() => {
        rendered.panels.register({
          id: "add",
          slot: "left.top",
          title: "Add",
          description: "Sections and elements to put on the page.",
          icon: SquarePlusIcon,
          component: () => <h2>Add</h2>,
        });
        rendered.panels.register({
          id: "undoHistory",
          slot: "left.bottom",
          title: "Undo History",
          description: "Your recent steps since you opened the site.",
          icon: HistoryIcon,
          component: () => <h2>Undo History</h2>,
        });
        rendered.panels.register({
          id: "versionHistory",
          slot: "left.bottom",
          title: "Version History",
          description: "Saved copies of your whole site.",
          icon: ArchiveRestoreIcon,
          component: () => <h2>Version History</h2>,
        });
        rendered.panels.register({
          id: "edit",
          slot: "right.top",
          title: "Edit",
          icon: SquarePlusIcon,
          component: () => <p>Edit</p>,
        });
      });
      const left = within(screen.getByRole("region", { name: "Left panels" }));
      return { ...rendered, left };
    }

    it("shows each tab's icon only, named by its panel's title", () => {
      const { left } = leftPanels();

      const tabs = left.getAllByRole("tab");
      expect(tabs.map((tab) => tab.getAttribute("aria-label"))).toEqual([
        "Add",
        "Undo History",
        "Version History",
      ]);
      for (const tab of tabs) {
        expect(tab.textContent).toBe("");
        expect(tab.querySelector("svg")).not.toBeNull();
      }
      // The panel's own heading is unchanged.
      expect(left.getByRole("heading", { name: "Add" })).toBeTruthy();
    });

    it("says what each panel is for in a tooltip on the keyboard's focus, which describes the tab", async () => {
      const { left } = leftPanels();
      const tab = left.getByRole("tab", { name: "Version History" });

      await act(async () => {
        tab.focus();
      });

      // It shows the name over the purpose, and describes the tab by the purpose alone: the
      // name is the tab's already, and would be read twice.
      await screen.findByRole("tooltip");
      const shown = document.querySelector('[data-slot="tooltip-content"]');
      expect(shown?.textContent).toContain("Version HistorySaved copies of your whole site.");
      const described = tab.getAttribute("aria-describedby");
      expect(described === null ? null : document.getElementById(described)?.textContent).toBe(
        "Saved copies of your whole site.",
      );
    });

    it("shows the tooltip on hover too", async () => {
      const { left } = leftPanels();

      await userEvent.setup().hover(left.getByRole("tab", { name: "Undo History" }));

      expect((await screen.findByRole("tooltip")).textContent).toContain(
        "Your recent steps since you opened the site.",
      );
    });

    it("still chooses a panel with a click or the arrow keys", async () => {
      const { left } = leftPanels();
      const user = userEvent.setup();

      await user.click(left.getByRole("tab", { name: "Undo History" }));
      const chosen = left.getByRole("tab", { name: "Undo History", selected: true });
      // Drawn as the chosen tab: its look follows `data-state`, which the tooltip mustn't take.
      expect(chosen.getAttribute("data-state")).toBe("active");
      expect(left.getByRole("tab", { name: "Add" }).getAttribute("data-state")).toBe("inactive");
      expect(left.getByRole("heading", { name: "Undo History" })).toBeTruthy();

      await user.keyboard("{ArrowRight}");
      expect(document.activeElement).toBe(left.getByRole("tab", { name: "Version History" }));
      expect(left.getByRole("heading", { name: "Version History" })).toBeTruthy();
    });

    it("leaves the other columns' tabs as titles", () => {
      leftPanels();
      const right = within(screen.getByRole("region", { name: "Right panels" }));

      expect(right.getByRole("tab", { name: "Edit" }).textContent).toBe("Edit");
    });

    it("keeps the title of a left panel with no icon", () => {
      renderLayout();

      const leftColumn = within(screen.getByRole("region", { name: "Left panels" }));
      expect(leftColumn.getByRole("tab", { name: "Add" }).textContent).toBe("Add");
    });
  });
});

describe("expandTo", () => {
  /**
   * A side column as the library sizes one: under 118 px, halfway to its 200 px, it folds. It opens
   * at `opensAt`, the strip's 36 px where the library leaves it folded.
   */
  const column = (opensAt = 275) => {
    let px = 36;
    const handle: ResizablePanelHandle = {
      collapse: () => {
        px = 36;
      },
      expand: () => {
        px = opensAt;
      },
      getSize: () => ({ asPercentage: (px / 960) * 100, inPixels: px }),
      isCollapsed: () => px === 36,
      resize: (size) => {
        const wanted = Number.parseFloat(String(size));
        px = wanted < 118 ? 36 : Math.max(wanted, 200);
      },
    };
    return handle;
  };

  it("opens a column at the width it's given, or where the library opens it", () => {
    const given = column();
    expandTo(given, "240px");
    expect(given.getSize().inPixels).toBe(240);
    const own = column();
    expandTo(own);
    expect(own.getSize().inPixels).toBe(275);
  });

  it("opens a column at the default when the width it had would fold it again (#1742)", () => {
    // A width under 118 px, as one read while the window shrank and the interface text grew was.
    const open = column();
    expandTo(open, "112px");
    expect(open.isCollapsed()).toBe(false);
    expect(open.getSize().inPixels).toBe(300);
    // Left folded by the library itself.
    const folded = column(36);
    expandTo(folded);
    expect(folded.getSize().inPixels).toBe(300);
  });
});
