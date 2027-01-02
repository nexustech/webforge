// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { finishTyping, isMac, QUIET_CONTROL_CLASSES } from "@webforge/editor-ui";
import { laidOut } from "@webforge/editor-ui/testing";
import { reason } from "@webforge/i18n";
import { LucideIcon } from "@webforge/site-components";
import { describedText } from "@webforge/test-utils";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Layer } from "../editor/layers.js";
import { canvasPointerForTest } from "../testing/fixtures.js";
import { fakeResizeObservers } from "../testing/resize-observers.test-helper.js";
import { dragRow, pickUp } from "../testing/row-drag.js";
import { LayersPanel, type LayersPanelActions, type LayersPanelProps } from "./LayersPanel.js";
import { dropIndex } from "./layer-rows.js";

/** The tooltip `element` shows on pointing at it (#1011). */
async function tooltipOf(element: Element | null | undefined): Promise<string | null> {
  if (element === null || element === undefined) return null;
  await userEvent.hover(element);
  const text = (await screen.findByRole("tooltip")).textContent;
  // Leaving the mark keeps it open while the pointer could be on its way to it: Escape closes it.
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
  return text;
}

/** The first row's arrow, for the mouse: hidden from screen readers, so it has no name. */
function firstArrow(): HTMLElement {
  const arrow = screen.getAllByRole("treeitem")[0]?.querySelector("button");
  if (arrow === null || arrow === undefined) throw new Error("no arrow");
  return arrow;
}

/** The platform's Mod key: Ctrl, or Cmd on a Mac. */
const MOD = isMac() ? { metaKey: true } : { ctrlKey: true };

afterEach(cleanup);

const layer = (id: string, extra: Partial<Layer> = {}): Layer => ({
  id,
  kind: "Heading",
  icon: "letter-h",
  name: undefined,
  hidden: false,
  children: [],
  ...extra,
});

const LAYERS: Layer[] = [
  layer("s1", {
    kind: "Section",
    children: [layer("a"), layer("b", { name: "Hours" }), layer("c", { hidden: true })],
  }),
  layer("s2", { kind: "Section" }),
];

/** Actions that do nothing, for tests that look at something else. */
const setUpActions = (): LayersPanelActions => ({
  select: vi.fn(),
  toggle: vi.fn(),
  selectMany: vi.fn(),
  rename: vi.fn(),
  setShown: vi.fn(),
  move: vi.fn(),
  moveUp: undefined,
  moveDown: undefined,
  duplicate: undefined,
  remove: undefined,
});

function setUp(
  selectedId: string | null = "a",
  toolbar = true,
  layoutLocked = false,
  alsoSelected: readonly string[] = [],
) {
  const command = () => (toolbar ? vi.fn() : undefined);
  const actions = {
    select: vi.fn(),
    toggle: vi.fn(),
    selectMany: vi.fn(),
    rename: vi.fn(),
    setShown: vi.fn(),
    move: vi.fn(),
    copy: vi.fn(),
    moveUp: command(),
    moveDown: command(),
    duplicate: command(),
    remove: command(),
    editText: command(),
  } satisfies LayersPanelActions;
  const menu = vi.fn((_: ComponentProps<NonNullable<LayersPanelProps["menu"]>>) => null);
  render(
    <LayersPanel
      canvas={canvasPointerForTest()}
      layers={LAYERS}
      selectedId={selectedId}
      alsoSelected={alsoSelected}
      actions={actions}
      layoutLocked={layoutLocked}
      menu={menu}
    />,
  );
  const item = (name: RegExp) => screen.getByRole("treeitem", { name });
  /** What the menu was last drawn with. */
  const lastMenu = () => menu.mock.calls.at(-1)?.[0];
  return { actions, item, lastMenu };
}

/**
 * `element`'s text as it shows and is read: without what's hidden in it, as the descriptions a
 * tooltip keeps in the page for its control (#1672).
 */
function readText(element: Element | null | undefined): string | undefined {
  if (element === null || element === undefined) return undefined;
  const copy = element.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll("[hidden]")) hidden.remove();
  return copy.textContent ?? "";
}

/** The rows shown, as their text. */
const shown = () => screen.queryAllByRole("treeitem").map((row) => readText(row));

describe("LayersPanel (F-ED-12)", () => {
  it("marks a layer with a note, its text on pointing at it and for screen readers (UX-17)", () => {
    render(
      <LayersPanel
        canvas={canvasPointerForTest()}
        layers={[layer("a", { note: "Swap this photo" }), layer("b")]}
        selectedId={null}
        alsoSelected={[]}
        actions={setUpActions()}
        layoutLocked={false}
      />,
    );

    const [noted, plain] = screen.getAllByRole("treeitem");
    // A short name, and the note's text as its description, read once the name has been.
    expect(readText(noted)).toBe("Heading, has a note");
    expect(noted?.getAttribute("aria-description")).toBe("Swap this photo");
    expect(plain?.hasAttribute("aria-description")).toBe(false);
    expect(readText(plain)).toBe("Heading");
  });

  it("shows a note's text on pointing at its mark (#1011)", async () => {
    render(
      <LayersPanel
        canvas={canvasPointerForTest()}
        layers={[layer("a", { note: "Swap this photo" })]}
        selectedId={null}
        alsoSelected={[]}
        actions={setUpActions()}
        layoutLocked={false}
      />,
    );
    const mark = screen.getByText(", has a note").parentElement;
    expect(await tooltipOf(mark)).toBe("Swap this photo");
  });

  it("marks the outermost unpublished layer with its eye, and dims the layers inside it (#1512)", () => {
    render(
      <LayersPanel
        canvas={canvasPointerForTest()}
        layers={[
          layer("s1", {
            kind: "Section",
            hidden: true,
            children: [layer("a"), layer("b", { hidden: true })],
          }),
          layer("s2", { kind: "Section", children: [layer("c")] }),
        ]}
        selectedId={null}
        alsoSelected={[]}
        actions={setUpActions()}
        layoutLocked={false}
      />,
    );

    const [section, inside, alsoHidden, shownSection, shownInside] =
      screen.getAllByRole("treeitem");
    // The eye of the layer set to Don't Publish says so, always showing (UX-23).
    const eye = screen.getByRole("button", {
      name: "Not published. Choose whether Section shows…",
    });
    expect(section?.contains(eye)).toBe(true);
    expect(eye.className).not.toContain("opacity-0");
    // Inside it: dimmed and said so, with an eye of its own only for how it shows itself.
    for (const row of [inside, alsoHidden]) {
      expect(row?.className).toContain("text-muted-foreground");
      expect(readText(row)).toContain(", not published, as it's inside an item that isn't");
    }
    // A shown layer's eye: quiet at rest, never hidden (#1697).
    const shownEye = inside?.querySelector("button[aria-haspopup]");
    expect(shownEye?.className).not.toContain("opacity-0");
    expect(shownEye?.className).toContain(QUIET_CONTROL_CLASSES);
    // Elsewhere, as before.
    for (const row of [shownSection, shownInside]) {
      expect(row?.className).not.toContain("text-muted-foreground");
      expect(readText(row)).not.toContain("not published");
    }
  });

  it("shows the tree with levels, names, the selection and hidden layers", () => {
    const { item } = setUp();

    const items = screen.getAllByRole("treeitem");
    expect(items.map((row) => [readText(row), row.getAttribute("aria-level")])).toEqual([
      ["Section", "1"],
      ["Heading", "2"],
      ["Hours Heading", "2"],
      ["Heading", "2"],
      ["Section", "1"],
    ]);
    expect(item(/^Hours/).getAttribute("aria-posinset")).toBe("2");
    expect(items[1]?.getAttribute("aria-selected")).toBe("true");
    expect(items[1]?.tabIndex).toBe(0);
    expect(items[0]?.tabIndex).toBe(-1);
    expect(
      screen.getByRole("button", { name: "Not published. Choose whether Heading shows…" }),
    ).toBeTruthy();
  });

  it("locks dragging, moving and hiding in Content mode, keeping selection and names (M3)", async () => {
    const { actions } = setUp("a", false, true);
    const rows = screen.getAllByRole("treeitem");

    expect(rows.every((row) => row.getAttribute("data-row-draggable") === "false")).toBe(true);
    expect(rows.some((row) => row.classList.contains("cursor-grab"))).toBe(false);
    fireEvent.keyDown(rows[1] as HTMLElement, { key: "ArrowDown", altKey: true, ...MOD });
    for (const eye of screen.getAllByRole("button", {
      name: /Choose whether .* shows…$/,
      hidden: true,
    })) {
      expect(eye.hasAttribute("disabled")).toBe(true);
      // Its tooltip says why after how it shows, also as its description (#1677).
      expect(describedText(eye)).toMatch(/switch to Design mode to change it\.$/);
    }
    fireEvent.keyDown(rows[1] as HTMLElement, { key: "ArrowDown" });

    expect(actions.move).not.toHaveBeenCalled();
    expect(actions.setShown).not.toHaveBeenCalled();
    expect(actions.select).toHaveBeenCalled();
  });

  it("selects on click and with the arrow keys; Mod+Alt+arrows move among siblings", async () => {
    const { actions } = setUp();
    const rows = screen.getAllByRole("treeitem");

    await userEvent.click(rows[4] as HTMLElement);
    fireEvent.keyDown(rows[1] as HTMLElement, { key: "ArrowDown" });
    fireEvent.keyDown(rows[1] as HTMLElement, { key: "ArrowUp" });
    fireEvent.keyDown(rows[0] as HTMLElement, { key: "ArrowUp" });
    fireEvent.keyDown(rows[1] as HTMLElement, { key: "ArrowDown", altKey: true, ...MOD });
    fireEvent.keyDown(rows[2] as HTMLElement, { key: "ArrowUp", altKey: true, ...MOD });
    fireEvent.keyDown(rows[1] as HTMLElement, { key: "Delete" });
    expect(actions.remove).toHaveBeenCalledOnce();

    expect(actions.select.mock.calls).toEqual([["s2"], ["b"], ["s1"]]);
    // Alt alone moves too, as Layers did first.
    fireEvent.keyDown(rows[3] as HTMLElement, { key: "ArrowUp", altKey: true });
    expect(actions.move.mock.calls).toEqual([
      ["a", 1],
      ["b", 0],
      ["c", 1],
    ]);
  });

  it("edits the selected layer's text on the page with Enter, as on the canvas (LF-17)", () => {
    const { actions } = setUp("a");
    const rows = screen.getAllByRole("treeitem");

    // Only the selected layer's, with Enter alone.
    fireEvent.keyDown(rows[2] as HTMLElement, { key: "Enter" });
    fireEvent.keyDown(rows[1] as HTMLElement, { key: "Enter", shiftKey: true });
    expect(actions.editText).not.toHaveBeenCalled();
    fireEvent.keyDown(rows[1] as HTMLElement, { key: "Enter" });
    expect(actions.editText).toHaveBeenCalledOnce();
  });

  it("leaves Enter alone while several layers are selected: text is one element's", () => {
    const { actions } = setUp("a", true, false, ["b"]);

    fireEvent.keyDown(screen.getAllByRole("treeitem")[1] as HTMLElement, { key: "Enter" });
    expect(actions.editText).not.toHaveBeenCalled();
  });

  it("walks the tree with Mod+arrows, as on the canvas (F-ED-27)", () => {
    const { actions } = setUp("b");
    const rows = screen.getAllByRole("treeitem");

    // Parent, first child, next sibling; nothing before the first.
    fireEvent.keyDown(rows[2] as HTMLElement, { key: "ArrowUp", ...MOD });
    fireEvent.keyDown(rows[0] as HTMLElement, { key: "ArrowDown", ...MOD });
    fireEvent.keyDown(rows[1] as HTMLElement, { key: "ArrowRight", ...MOD });
    fireEvent.keyDown(rows[1] as HTMLElement, { key: "ArrowLeft", ...MOD });
    fireEvent.keyDown(rows[0] as HTMLElement, { key: "ArrowRight", ...MOD });

    expect(actions.select.mock.calls).toEqual([["s1"], ["a"], ["b"], ["s2"]]);
    expect(actions.move).not.toHaveBeenCalled();
  });

  it("selects several: Ctrl/Cmd-click adds or takes away, Shift-click a range (1.31)", async () => {
    const { actions } = setUp("a", true, false, ["s2"]);
    const rows = screen.getAllByRole("treeitem");

    expect(screen.getByRole("tree").getAttribute("aria-multiselectable")).toBe("true");
    expect(rows.map((row) => row.getAttribute("aria-selected"))).toEqual([
      "false",
      "true",
      "false",
      "false",
      "true",
    ]);
    fireEvent.click(rows[2] as HTMLElement, { ctrlKey: true });
    fireEvent.click(rows[2] as HTMLElement, { metaKey: true });
    // From the last row clicked without Shift (b) to c, as listed: the clicked one shown.
    fireEvent.click(rows[3] as HTMLElement, { shiftKey: true });

    expect(actions.toggle.mock.calls).toEqual([["b"], ["b"]]);
    expect(actions.selectMany.mock.calls).toEqual([[["c", "b"]]]);
    expect(actions.select).not.toHaveBeenCalled();
  });

  it("moves all selected layers with Mod+Alt+arrows, as the Edit menu does (1.31)", () => {
    const { actions } = setUp("a", true, false, ["b"]);
    const rows = screen.getAllByRole("treeitem");

    fireEvent.keyDown(rows[1] as HTMLElement, { key: "ArrowDown", altKey: true, ...MOD });
    fireEvent.keyDown(rows[1] as HTMLElement, { key: "ArrowUp", altKey: true, ...MOD });

    expect(actions.moveDown).toHaveBeenCalledOnce();
    expect(actions.moveUp).toHaveBeenCalledOnce();
    expect(actions.move).not.toHaveBeenCalled();
  });

  it("keeps a Shift-click range's start on the last row clicked without Shift (#259 review)", () => {
    const { actions } = setUp("s2");
    const rows = screen.getAllByRole("treeitem");

    fireEvent.click(rows[1] as HTMLElement);
    fireEvent.click(rows[3] as HTMLElement, { shiftKey: true });
    // From a again, not from c: the start stays where it was.
    fireEvent.click(rows[2] as HTMLElement, { shiftKey: true });
    fireEvent.click(rows[4] as HTMLElement, { ctrlKey: true });
    fireEvent.click(rows[3] as HTMLElement, { shiftKey: true });

    expect(actions.selectMany.mock.calls).toEqual([[["c", "a", "b"]], [["b", "a"]], [["c", "s2"]]]);
  });

  it("renames with F2 or a double-click; Enter keeps the name, Escape cancels", async () => {
    const { actions, item } = setUp();

    fireEvent.keyDown(screen.getAllByRole("treeitem")[1] as HTMLElement, { key: "F2" });
    const field = screen.getByRole("textbox", { name: "Name for this Heading" });
    await userEvent.type(field, "Opening times{Enter}");
    await userEvent.dblClick(item(/^Hours/));
    await userEvent.type(screen.getByRole("textbox"), "{Escape}");
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    expect(actions.rename.mock.calls).toEqual([["a", "Opening times"]]);
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("keeps a name still being typed as the site is saved, its box open still (#3261)", async () => {
    const { actions } = setUp();
    fireEvent.keyDown(screen.getAllByRole("treeitem")[1] as HTMLElement, { key: "F2" });
    const field = screen.getByRole("textbox", { name: "Name for this Heading" });
    await userEvent.type(field, "Opening ");
    act(() => void finishTyping({ leaving: false }));

    expect(actions.rename.mock.calls).toEqual([["a", "Opening "]]);
    expect(document.activeElement).toBe(field);
    await userEvent.type(field, "times{Enter}");
    expect(actions.rename.mock.calls.at(-1)).toEqual(["a", "Opening times"]);
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("shows, hides while editing or keeps off the website with the eye's menu, selecting nothing (UX-23)", async () => {
    const { actions } = setUp();

    await userEvent.click(
      screen.getByRole("button", { name: "Shown. Choose whether “Hours” shows…" }),
    );
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Don't Publish" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Not published. Choose whether Heading shows…" }),
    );
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Hide While Editing" }));

    expect(actions.setShown.mock.calls).toEqual([
      ["b", "hidden"],
      ["c", "editorHidden"],
    ]);
    expect(actions.select).not.toHaveBeenCalled();
  });

  it("offers Hide While Editing on any layer but the shared Header or Footer itself (UX-23)", async () => {
    render(
      <LayersPanel
        canvas={canvasPointerForTest()}
        layers={[layer("header", { kind: "Header", region: "header" }), layer("a")]}
        selectedId={null}
        alsoSelected={[]}
        actions={setUpActions()}
        layoutLocked={false}
      />,
    );
    const item = () => screen.getByRole("menuitemradio", { name: "Hide While Editing" });
    const disabled = () => item().getAttribute("aria-disabled");

    await userEvent.click(
      screen.getByRole("button", { name: "Shown. Choose whether Header shows…" }),
    );
    expect(disabled()).toBe("true");
    // Saying why, under it and to a screen reader (#1677).
    const why = "The Header is on every page: choose Don't Publish to leave it off this one.";
    expect(describedText(item())).toBe(why);
    expect(item().textContent).toContain(why);
    await userEvent.keyboard("{Escape}");
    await userEvent.click(
      screen.getByRole("button", { name: "Shown. Choose whether Heading shows…" }),
    );
    expect(disabled()).toBeNull();
    expect(describedText(item())).toBe("");
  });

  it("puts the focus back on the row when the eye's menu closes, selecting nothing", async () => {
    const { actions } = setUp(null);

    await userEvent.click(
      screen.getByRole("button", { name: "Shown. Choose whether “Hours” shows…" }),
    );
    await userEvent.keyboard("{Escape}");

    await vi.waitFor(() => expect(document.activeElement?.getAttribute("data-layer")).toBe("b"));
    expect(actions.select).not.toHaveBeenCalled();
  });

  it("moves a dragged layer among its siblings only", () => {
    const { actions } = setUp();
    const rows = screen.getAllByRole("treeitem");
    const drag = (from: number, to: number) =>
      dragRow(rows[from] as HTMLElement, rows[to] as HTMLElement);

    // happy-dom lays nothing out, so every drop lands before the row it is on.
    drag(1, 3);
    drag(3, 1);
    // Another Section's sibling, and onto itself: nothing moves.
    drag(1, 4);
    drag(2, 2);

    expect(actions.move.mock.calls).toEqual([
      ["a", 1],
      ["c", 0],
    ]);
  });

  it("points at a row's element on the canvas, and marks a dragged layer's drop there (SP-8, SP-10)", () => {
    const canvas = canvasPointerForTest();
    const view = render(
      <LayersPanel layers={LAYERS} selectedId={null} actions={setUpActions()} canvas={canvas} />,
    );
    const rows = screen.getAllByRole("treeitem");

    fireEvent.pointerEnter(rows[2] as HTMLElement);
    fireEvent.pointerLeave(rows[2] as HTMLElement);
    expect(canvas.calls).toEqual([
      ["outline", "b"],
      ["outline", null],
    ]);

    // "Hours" over its sibling a: before it, as happy-dom lays nothing out.
    const drag = pickUp(rows[2] as HTMLElement, rows[1] as HTMLElement);
    expect(canvas.calls.at(-1)).toEqual([
      "markDrop",
      { nodeId: "a", place: "before", name: "Hours" },
    ]);
    // Over a row it can't go to: no mark.
    drag.over(rows[4] as HTMLElement);
    expect(canvas.calls.at(-1)).toEqual(["markDrop", null]);
    drag.cancel();

    view.unmount();
    // Nothing is left outlined or marked once the panel goes.
    const last = (kind: string) => canvas.calls.findLast(([each]) => each === kind)?.[1];
    expect(last("outline")).toBeNull();
    expect(last("markDrop")).toBeNull();
  });

  it("takes the outline away when the hovered row goes, as when its layer is deleted (#421 review)", () => {
    const canvas = canvasPointerForTest();
    const props = { selectedId: null, actions: setUpActions(), canvas };
    const view = render(<LayersPanel layers={LAYERS} {...props} />);
    // Nothing shown yet: nothing cleared either (a breadcrumb's outline stays).
    expect(canvas.calls).toEqual([]);

    fireEvent.pointerEnter(screen.getAllByRole("treeitem")[2] as HTMLElement);
    const [section, ...rest] = LAYERS;
    const withoutHours =
      section === undefined
        ? []
        : [{ ...section, children: section.children.filter((each) => each.id !== "b") }, ...rest];
    view.rerender(<LayersPanel layers={withoutHours} {...props} />);

    expect(canvas.calls).toEqual([
      ["outline", "b"],
      ["outline", null],
    ]);
  });

  it("copies a layer dragged with Ctrl or Cmd, with Shift for a linked copy (1.35, UX-4)", () => {
    const { actions } = setUp();
    const rows = screen.getAllByRole("treeitem");
    const drag = (
      from: number,
      to: number,
      keys: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean },
    ) =>
      // The keys held from before the press, as the browser's own drag couldn't take them (#271).
      dragRow(rows[from] as HTMLElement, rows[to] as HTMLElement, keys);

    // happy-dom lays nothing out: each drop lands before its row, counted with the original there.
    drag(1, 3, { ctrlKey: true });
    drag(3, 1, { metaKey: true, shiftKey: true });
    // Onto itself, a copy goes next to it; another Section's sibling still isn't a target.
    drag(2, 2, { ctrlKey: true });
    drag(1, 4, { ctrlKey: true });

    expect(actions.copy.mock.calls).toEqual([
      ["a", 2, false],
      ["c", 0, true],
      ["b", 1, false],
    ]);
    expect(actions.move).not.toHaveBeenCalled();
  });

  it("doesn't drag a selected layer while others are selected too, but drags one that isn't (#262)", () => {
    setUp("a", true, false, ["b"]);
    const draggable = screen.getAllByRole("treeitem").map((row) => [
      row.getAttribute("data-layer"),
      row.getAttribute("data-row-draggable"),
      // The grab cursor on the rows that drag, and only on them (#1744).
      row.classList.contains("cursor-grab"),
    ]);

    expect(draggable).toEqual([
      ["s1", "true", true],
      ["a", "false", false],
      ["b", "false", false],
      ["c", "true", true],
      ["s2", "true", true],
    ]);
  });

  it("works out where a dropped layer lands", () => {
    expect(dropIndex(0, 2, true)).toBe(2);
    expect(dropIndex(0, 2, false)).toBe(1);
    expect(dropIndex(2, 0, false)).toBe(0);
    expect(dropIndex(2, 0, true)).toBe(1);
  });

  it("says in the toolbar's tooltips why a button is off in Content mode (#1010)", async () => {
    // A canvas command's reason is its command's, as the Edit menu shows it.
    const actions = {
      ...setUpActions(),
      reasons: { moveUp: reason("shell.disabled.layoutLocked") },
    };
    render(
      <LayersPanel
        canvas={canvasPointerForTest()}
        layers={LAYERS}
        selectedId="a"
        actions={actions}
        layoutLocked
      />,
    );
    const moveUp = screen.getByRole("button", { name: "Move up" });
    expect(await tooltipOf(moveUp)).toBe(
      "Move up The layout is locked in Content mode: switch to Design mode to change it.",
    );
    cleanup();
    // Hiding isn't a command: the panel says why itself.
    render(
      <LayersPanel
        canvas={canvasPointerForTest()}
        layers={LAYERS}
        selectedId="a"
        actions={actions}
        layoutLocked
      />,
    );
    const hide = screen.getByRole("button", { name: /^Don't publish/ });
    expect(await tooltipOf(hide)).toMatch(/switch to Design mode/);
    cleanup();
    // Renaming isn't locked: on, so just its name.
    render(
      <LayersPanel
        canvas={canvasPointerForTest()}
        layers={LAYERS}
        selectedId="a"
        actions={actions}
        layoutLocked
      />,
    );
    const rename = screen.getByRole("button", { name: "Rename" });
    expect(await tooltipOf(rename)).toBe("Rename");
  });

  it("runs the toolbar on the selected layer, and disables what isn't available", async () => {
    const { actions } = setUp("b");

    for (const name of ["Move up", "Move down", "Duplicate", "Delete"]) {
      await userEvent.click(screen.getByRole("button", { name }));
    }
    await userEvent.click(screen.getByRole("button", { name: "Don't publish “Hours”" }));
    await userEvent.click(screen.getByRole("button", { name: "Rename" }));

    expect(actions.moveUp).toHaveBeenCalledOnce();
    expect(actions.remove).toHaveBeenCalledOnce();
    expect(actions.setShown).toHaveBeenCalledWith("b", "hidden");
    expect(screen.getByRole("textbox")).toBeTruthy();
  });

  it("disables the toolbar without a selection or commands, and says when the page is empty", async () => {
    setUp(null, false);

    expect(screen.getByRole("button", { name: "Rename" }).getAttribute("aria-disabled")).toBe(
      "true",
    );
    // Its name with nothing after it, not "Don't publish " (#1011); its tooltip says why it's off.
    const hide = screen.getByRole("button", { name: "Don't publish" });
    expect(await tooltipOf(hide)).toBe("Don't publish Nothing selected: select an element first.");
    expect(screen.getAllByRole("treeitem")[0]?.tabIndex).toBe(0);
    cleanup();

    render(
      <LayersPanel
        canvas={canvasPointerForTest()}
        layers={[]}
        selectedId={null}
        actions={{
          select: vi.fn(),
          toggle: vi.fn(),
          selectMany: vi.fn(),
          rename: vi.fn(),
          setShown: vi.fn(),
          move: vi.fn(),
          moveUp: undefined,
          moveDown: undefined,
          duplicate: undefined,
          remove: undefined,
        }}
      />,
    );
    expect(screen.getByText(/no sections yet/)).toBeTruthy();
  });

  describe("tools (1.35)", () => {
    it("collapses and expands a layer with its arrow, ←/→, and the whole tree at once", async () => {
      setUp(null);
      const first = () => screen.getAllByRole("treeitem")[0];
      expect(first()?.getAttribute("aria-expanded")).toBe("true");
      expect(screen.getAllByRole("treeitem")[4]?.getAttribute("aria-expanded")).toBeNull();

      await userEvent.click(firstArrow());
      expect(shown()).toEqual(["Section", "Section"]);
      expect(first()?.getAttribute("aria-expanded")).toBe("false");
      expect(screen.getByRole("treeitem", { name: "Section", expanded: false })).toBeTruthy();

      fireEvent.keyDown(screen.getAllByRole("treeitem")[0] as HTMLElement, { key: "ArrowRight" });
      expect(shown()).toHaveLength(5);
      fireEvent.keyDown(screen.getAllByRole("treeitem")[0] as HTMLElement, { key: "ArrowLeft" });
      expect(shown()).toHaveLength(2);

      await userEvent.click(screen.getByRole("button", { name: "Expand all" }));
      expect(shown()).toHaveLength(5);
      await userEvent.click(screen.getByRole("button", { name: "Collapse all" }));
      expect(shown()).toEqual(["Section", "Section"]);
    });

    it("goes to a layer's first child with →, its parent with ←", () => {
      const { actions } = setUp("a");
      const [section, first] = screen.getAllByRole("treeitem");

      fireEvent.keyDown(section as HTMLElement, { key: "ArrowRight" });
      fireEvent.keyDown(first as HTMLElement, { key: "ArrowLeft" });

      expect(actions.select.mock.calls).toEqual([["a"], ["s1"]]);
    });

    it("collapses the selected layer's parent, and opens it for a layer selected elsewhere", async () => {
      const props = {
        layers: LAYERS,
        actions: {
          select: vi.fn(),
          toggle: vi.fn(),
          selectMany: vi.fn(),
          rename: vi.fn(),
          setShown: vi.fn(),
          move: vi.fn(),
          moveUp: undefined,
          moveDown: undefined,
          duplicate: undefined,
          remove: undefined,
        },
      };
      const canvas = canvasPointerForTest();
      const view = render(<LayersPanel canvas={canvas} {...props} selectedId="a" />);

      // Collapsing the selected layer's parent hides it (#223 review).
      await userEvent.click(firstArrow());
      expect(shown()).toEqual(["Section", "Section"]);

      // Selected elsewhere (the canvas): the layers it is in open, once.
      view.rerender(<LayersPanel canvas={canvas} {...props} selectedId="b" />);
      expect(shown()).toEqual(["Section", "Heading", "Hours Heading", "Heading", "Section"]);
      await userEvent.click(screen.getByRole("button", { name: "Collapse all" }));
      expect(shown()).toEqual(["Section", "Section"]);
    });

    it("filters by name or kind, keeping the layers a match is in; Esc clears it", async () => {
      setUp(null);
      const filter = screen.getByRole("searchbox", { name: "Filter layers" });

      await userEvent.type(filter, "hours");
      expect(shown()).toEqual(["Section", "Hours Heading"]);
      await userEvent.clear(filter);
      await userEvent.type(filter, "SECTION");
      expect(shown()).toEqual(["Section", "Section"]);
      await userEvent.type(filter, "x");
      expect(shown()).toEqual([]);
      expect(screen.getByText("No layers match")).toBeTruthy();

      await userEvent.type(filter, "{Escape}");
      expect((filter as HTMLInputElement).value).toBe("");
      expect(shown()).toHaveLength(5);
    });

    it("says why a row's arrow is off while it's filtered, and does nothing on it (#2801)", async () => {
      const { actions } = setUp(null);
      expect(await tooltipOf(firstArrow())).toBe("Collapse Section");
      await userEvent.unhover(firstArrow());

      await userEvent.type(screen.getByRole("searchbox", { name: "Filter layers" }), "hours");
      expect(firstArrow().getAttribute("aria-disabled")).toBe("true");
      // Off the box, as Escape, which closes the tooltip below, clears the filter in it.
      act(() => screen.getByRole("searchbox", { name: "Filter layers" }).blur());
      expect(await tooltipOf(firstArrow())).toBe(
        `Collapse Section ${reason("layers.arrow.filtering")}`,
      );
      // Neither to the row: it isn't selected or renamed.
      await userEvent.click(firstArrow());
      await userEvent.dblClick(firstArrow());
      firstArrow().focus();
      await userEvent.keyboard("{Enter} ");
      expect(shown()).toEqual(["Section", "Hours Heading"]);
      expect(actions.select).not.toHaveBeenCalled();
      expect(actions.toggle).not.toHaveBeenCalled();
      expect(screen.queryByRole("textbox", { name: /^Name/ })).toBeNull();
      expect(document.activeElement).toBe(firstArrow());

      await userEvent.clear(screen.getByRole("searchbox", { name: "Filter layers" }));
      await userEvent.click(firstArrow());
      expect(shown()).toEqual(["Section", "Section"]);
    });

    it("marks the rows a dragged layer can't go to, before anything is dropped", () => {
      const { actions } = setUp();
      const rows = screen.getAllByRole("treeitem");

      // Picked up over itself, where it changes nothing.
      const drag = pickUp(rows[1] as HTMLElement, rows[1] as HTMLElement);

      expect(screen.getAllByRole("treeitem").map((row) => row.getAttribute("data-drop"))).toEqual([
        "not-allowed",
        null,
        null,
        null,
        "not-allowed",
      ]);
      // Over one of them, the row and the panel say it can't go there.
      drag.over(rows[4] as HTMLElement);
      expect(screen.getAllByRole("treeitem")[4]?.className).toContain("var(--destructive)");
      expect(screen.getByRole("status").textContent).toBe(
        "Heading can only move among its own section's elements.",
      );
      drag.drop(rows[4] as HTMLElement);

      expect(actions.move).not.toHaveBeenCalled();
      expect(screen.getAllByRole("treeitem").some((row) => row.hasAttribute("data-drop"))).toBe(
        false,
      );
    });

    it("opens the element menu on a right-click or Shift+F10, selecting the layer first", async () => {
      const { actions, lastMenu } = setUp("a");
      expect(lastMenu()?.at).toBeNull();

      fireEvent.contextMenu(screen.getAllByRole("treeitem")[2] as HTMLElement, {
        button: 2,
        clientX: 20,
        clientY: 30,
      });
      expect(actions.select).toHaveBeenCalledWith("b");
      expect(lastMenu()?.at).toEqual({ x: 20, y: 30 });

      act(() => lastMenu()?.onClose());
      expect(lastMenu()?.at).toBeNull();
      // Shift+F10 or the Menu key: the browser's contextmenu, with no pointer, opens it by the row.
      fireEvent.contextMenu(screen.getAllByRole("treeitem")[1] as HTMLElement);
      expect(lastMenu()?.at).toEqual({ x: 16, y: 0 });

      // Closed, it gives the focus back to the selected layer's row (#223 review).
      act(() => lastMenu()?.onCloseFocus());
      await waitFor(() =>
        expect(document.activeElement?.getAttribute("data-layer")).toBe(
          screen.getAllByRole("treeitem")[1]?.getAttribute("data-layer"),
        ),
      );

      // Its Rename, which the menu calls once it has closed (and then nothing else), renames the
      // selected layer in place, and the name field keeps the focus.
      act(() => lastMenu()?.onRename());
      const field = screen.getByRole("textbox", { name: "Name for this Heading" });
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(document.activeElement).toBe(field);
    });

    it("draws each layer's own icon, hidden from screen readers, one being renamed's too (#1753)", async () => {
      const { container } = render(
        <LayersPanel
          canvas={canvasPointerForTest()}
          layers={[layer("s", { kind: "Hero", icon: "layout-template" }), layer("a")]}
          selectedId="a"
          actions={setUpActions()}
        />,
      );
      const { container: drawn } = render(
        <>
          <LucideIcon name="layout-template" />
          <LucideIcon name="letter-h" />
        </>,
      );
      const [hero, heading] = [...drawn.querySelectorAll("svg")].map((svg) => svg.innerHTML);
      const icons = () =>
        [...container.querySelectorAll("[role=treeitem]")].map((row) => {
          // After the arrow, or the room for one: what comes before the name.
          const icon = row.querySelector(":scope > svg");
          expect(icon?.getAttribute("aria-hidden")).toBe("true");
          return icon?.innerHTML;
        });

      expect(icons()).toEqual([hero, heading]);
      await userEvent.dblClick(screen.getAllByRole("treeitem")[1] as HTMLElement);
      expect(screen.getByRole("textbox", { name: "Name for this Heading" })).toBeDefined();
      expect(icons()).toEqual([hero, heading]);
    });

    it("shows in the toolbar what Show and Don't Publish do, as the canvas's bar does (#1753)", () => {
      const toolbarEye = (hidden: boolean) => {
        const { container, unmount } = render(
          <LayersPanel
            canvas={canvasPointerForTest()}
            layers={[layer("a", { hidden })]}
            selectedId="a"
            actions={setUpActions()}
          />,
        );
        const eye = container.querySelector("[role=toolbar] [class*='lucide-eye']");
        const drawn = eye?.classList.contains("lucide-eye-off") === true ? "crossed" : "open";
        unmount();
        return drawn;
      };

      expect(toolbarEye(false)).toBe("crossed");
      expect(toolbarEye(true)).toBe("open");
    });

    it("marks locked and animated layers, as it marks linked and hidden ones", async () => {
      render(
        <LayersPanel
          canvas={canvasPointerForTest()}
          layers={[
            layer("h", { kind: "Header", locked: true }),
            layer("t", { kind: "Text", animated: true }),
            layer("c", { kind: "Section", sharedSection: "Hours" }),
          ]}
          selectedId={null}
          actions={{
            select: vi.fn(),
            toggle: vi.fn(),
            selectMany: vi.fn(),
            rename: vi.fn(),
            setShown: vi.fn(),
            move: vi.fn(),
            moveUp: undefined,
            moveDown: undefined,
            duplicate: undefined,
            remove: undefined,
          }}
        />,
      );

      expect(shown()).toEqual([
        "Locked: it can't be moved or deleted Header",
        "Animated Text",
        "Linked copy of “Hours” Section",
      ]);
      const locked = screen.getByText("Locked: it can't be moved or deleted").parentElement;
      const animated = screen.getByText("Animated").parentElement;
      expect(await tooltipOf(locked)).toBe("Locked: it can't be moved or deleted");
      expect(await tooltipOf(animated)).toBe("Animated");
    });
  });
});

describe("LayersPanel's shared Header and Footer (#673)", () => {
  const header = layer("header", { kind: "Header", region: "header" });
  const footer = layer("footer", { kind: "Footer", region: "footer" });

  it("marks them as on every page, and still says when the page has no sections of its own", () => {
    render(
      <LayersPanel
        canvas={canvasPointerForTest()}
        layers={[header, footer]}
        selectedId={null}
        actions={setUpActions()}
      />,
    );

    expect(shown()).toEqual(["On every page Header", "On every page Footer"]);
    expect(
      screen.getByText("This page has no sections yet. Add one from the Add panel's Sections."),
    ).toBeTruthy();
  });

  it("drags no section beside them, nor them among the sections", () => {
    const actions = setUpActions();
    render(
      <LayersPanel
        canvas={canvasPointerForTest()}
        layers={[header, ...LAYERS, footer]}
        selectedId={null}
        actions={actions}
      />,
    );
    const row = (id: string) => document.querySelector(`[data-layer="${id}"]`) as HTMLElement;

    expect(row("header").getAttribute("draggable")).not.toBe("true");
    dragRow(row("s2"), row("header"));
    dragRow(row("s1"), row("footer"), {}, "after");
    expect(actions.move).not.toHaveBeenCalled();
    // Among the page's own, as before.
    dragRow(row("s2"), row("s1"));
    expect(actions.move).toHaveBeenCalledWith("s2", 1);
  });
});

describe("a cut name's tooltip on the keyboard (#2836)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows a cut name whole as an arrow key reaches its row, and not as a menu gives it the focus back (#2836)", async () => {
    // A frame that comes long after the key's own work is done, as a busy machine's does.
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((run) =>
      Number(setTimeout(() => run(0), 30)),
    );
    const { item, lastMenu } = setUp("b");
    /** The Section's first Heading, above Hours. */
    const first = () => screen.getAllByRole("treeitem", { name: /^Heading/ })[0] as HTMLElement;
    // A test's page lays nothing out: cut Hours's name short by hand.
    const name = item(/Hours/).querySelector(".truncate");
    if (name === null) throw new Error("no name");
    laidOut(name, 400, 100);

    act(() => first().focus());
    await userEvent.keyboard("{ArrowDown}");
    expect((await screen.findByRole("tooltip")).textContent).toBe("Hours Heading");
    expect(document.activeElement).toBe(item(/Hours/));

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
    act(() => first().focus());
    act(() => lastMenu()?.onCloseFocus?.());
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});

describe("LayersPanel's toolbar at the side column's narrowest (#2729)", () => {
  /** The toolbar's width and its content's, as a browser lays them out; every other box is 0. */
  const widths = { clientWidth: 200, scrollWidth: 248 };

  /** Measures the toolbar as `widths` says (200 px of room for 248 px of buttons, at first). */
  function narrow() {
    widths.clientWidth = 200;
    widths.scrollWidth = 248;
    for (const property of ["clientWidth", "scrollWidth"] as const) {
      vi.spyOn(HTMLElement.prototype, property, "get").mockImplementation(function (
        this: HTMLElement,
      ) {
        return this.getAttribute("role") === "toolbar" ? widths[property] : 0;
      });
    }
    return fakeResizeObservers();
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const more = () => screen.getByRole("button", { name: "More layer actions" });
  const menuItem = (name: string) => screen.findByRole("menuitem", { name });

  it("moves Rename, Expand all and Collapse all into its More menu, and back once there's room", () => {
    const observers = narrow();
    setUp("b");

    for (const name of ["Rename", "Expand all", "Collapse all"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
    for (const name of ["Move up", "Move down", "Duplicate", "Don't publish “Hours”", "Delete"]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
    expect(more()).toBeTruthy();

    // The column widened: the three come back, and "…" goes.
    widths.clientWidth = 300;
    const toolbar = screen.getByRole("toolbar", { name: "Layer actions" });
    observers.resize(toolbar);
    expect(screen.getByRole("button", { name: "Rename" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Expand all" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "More layer actions" })).toBeNull();
  });

  it("names its More button in the editor's own tooltip", async () => {
    narrow();
    setUp("b");
    expect(await tooltipOf(more())).toBe("More layer actions");
  });

  it("expands and collapses the whole tree from the menu", async () => {
    narrow();
    setUp(null);

    await userEvent.click(more());
    await userEvent.click(await menuItem("Collapse All"));
    expect(shown()).toEqual(["Section", "Section"]);
    await userEvent.click(more());
    await userEvent.click(await menuItem("Expand All"));
    expect(shown()).toHaveLength(5);
  });

  it("puts the focus back on its More button when the menu closes without a choice", async () => {
    narrow();
    setUp("b");

    await userEvent.click(more());
    await menuItem("Rename");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(document.activeElement).toBe(more()));
  });

  it("renames the selected layer in place from the menu, the focus in its name field", async () => {
    narrow();
    setUp("b");

    await userEvent.click(more());
    await userEvent.click(await menuItem("Rename"));

    const field = await screen.findByRole("textbox", { name: /^Name for this/ });
    await waitFor(() => expect(document.activeElement).toBe(field));
  });

  it("has the menu's Rename off with nothing selected, saying why as the button did", async () => {
    narrow();
    setUp(null);

    await userEvent.click(more());
    const rename = await menuItem("Rename");
    expect(rename.getAttribute("aria-disabled")).toBe("true");
    expect(describedText(rename)).toBe("Nothing selected: select an element first.");
    await userEvent.click(rename);
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("in Content mode, keeps the moves off with their reasons and the menu's three on", async () => {
    narrow();
    render(
      <LayersPanel
        canvas={canvasPointerForTest()}
        layers={LAYERS}
        selectedId="a"
        actions={{ ...setUpActions(), reasons: { moveUp: reason("shell.disabled.layoutLocked") } }}
        layoutLocked
      />,
    );

    for (const name of ["Move up", "Move down", "Duplicate", "Delete"]) {
      expect(screen.getByRole("button", { name }).getAttribute("aria-disabled")).toBe("true");
    }
    expect(await tooltipOf(screen.getByRole("button", { name: "Move up" }))).toMatch(
      /switch to Design mode/,
    );
    const hide = screen.getByRole("button", { name: /^Don't publish/ });
    expect(await tooltipOf(hide)).toMatch(/switch to Design mode/);

    await userEvent.click(more());
    for (const name of ["Rename", "Expand All", "Collapse All"]) {
      expect((await menuItem(name)).getAttribute("aria-disabled")).toBeNull();
    }
  });
});
