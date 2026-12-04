// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorLevelProvider } from "@webforge/editor-ui";
import type { GripPicker as GripPickerRequest } from "@webforge/engine";
import { createFakeEngine } from "@webforge/test-utils/renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sessionWith } from "../testing/fixtures.js";
import { currentPage } from "./editor-session.js";
import { changeField } from "./field-change.js";
import { GripPicker } from "./GripPicker.js";

afterEach(cleanup);

function setUp(level: "simple" | "advanced" = "simple") {
  const session = sessionWith();
  const engine = createFakeEngine();
  const flush = vi.fn();
  const focusGrip = vi.fn();
  render(
    <EditorLevelProvider level={level}>
      <GripPicker engine={engine} session={session} flush={flush} />
    </EditorLevelProvider>,
  );
  const section = () => currentPage(session)?.doc.content[0]?.props;
  // The steps the picker made, after those that stored the value it shows.
  let stored = 0;
  const labels = () =>
    session.history
      .entries()
      .slice(stored)
      .map((entry) => entry.label);
  /** Opens the picker on a grip of a field the document holds `value` in, as the canvas shows it. */
  const open = (request: Partial<GripPickerRequest> = {}) => {
    const { nodeId = "section-1", field = "padding" } = request;
    if (request.value !== undefined) changeField(session, () => {}, nodeId, field, request.value);
    stored = session.history.entries().length;
    act(() =>
      engine.pickAtGrip({
        nodeId: "section-1",
        field: "padding",
        side: "top",
        label: "Space inside",
        sides: ["top", "right", "bottom", "left"],
        scope: "side",
        value: section()?.padding,
        x: 200,
        y: 120,
        width: 24,
        height: 28,
        focusGrip,
        ...request,
      }),
    );
  };
  return { session, flush, labels, section, open, focusGrip };
}

const picker = (name: string) => within(screen.getByRole("menu", { name }));
const checked = (name: string) =>
  picker(name)
    .getAllByRole("menuitemradio")
    .filter((item) => item.getAttribute("aria-checked") === "true")
    .map((item) => item.textContent);

describe("GripPicker (#1830)", () => {
  it("shows the side's size for the device shown, and sets the one chosen as one step", async () => {
    const { session, flush, labels, section, open } = setUp();
    session.setViewport("mobile");
    open({ value: { top: "m" } });

    expect(checked("Space inside Top")).toEqual(["M", "This Side"]);
    await userEvent.click(picker("Space inside Top").getByRole("menuitemradio", { name: "L" }));

    expect(screen.queryByRole("menu")).toBeNull();
    expect(labels()).toEqual(["Changed Section space inside on Mobile"]);
    expect(flush).toHaveBeenCalled();
    expect(JSON.stringify(section()?.padding)).toContain('"top":"l"');
  });

  it("starts its sides at what the keys held chose, and sets those sides", async () => {
    const { labels, section, open } = setUp();
    open({ side: "left", scope: "pair", value: { top: "m", bottom: "m" } });
    const shown = picker("Space inside Left");

    expect(checked("Space inside Left")).toEqual(["Default", "Left and Right"]);
    // Choosing the sides keeps it open, for the size.
    await userEvent.click(shown.getByRole("menuitemradio", { name: "Every Side" }));
    await userEvent.click(shown.getByRole("menuitemradio", { name: "S" }));

    expect(labels()).toEqual(["Changed Section space inside"]);
    expect(section()?.padding).toEqual({ top: "s", right: "s", bottom: "s", left: "s" });
  });

  /** A Heading's margin, which has its top and bottom only, from its bottom grip. */
  const headingMargin = {
    nodeId: "heading-1",
    field: "margin",
    side: "bottom",
    label: "Space outside",
    sides: ["top", "bottom"],
    value: { bottom: "l" },
  } as const;

  it("offers a margin's two sides only, and Default unsets the side", async () => {
    const { labels, open } = setUp();
    open(headingMargin);
    const shown = picker("Space outside Bottom");

    expect(
      shown
        .getAllByRole("menuitemradio")
        .slice(-2)
        .map((item) => item.textContent),
    ).toEqual(["This Side", "Top and Bottom"]);
    await userEvent.click(shown.getByRole("menuitemradio", { name: "Default" }));

    expect(labels()).toEqual(["Changed Heading space outside"]);
  });

  it("starts at the pair for every side of a field with two, its every side", () => {
    const { open } = setUp();
    open({ ...headingMargin, scope: "every" });

    expect(checked("Space outside Bottom")).toEqual(["L", "Top and Bottom"]);
  });

  it("closes on Esc with nothing changed, the focus back on the grip", async () => {
    const { labels, open, focusGrip } = setUp();
    open({ value: { top: "m" } });

    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("menu")).toBeNull();
    expect(labels()).toEqual([]);
    expect(focusGrip).toHaveBeenCalledOnce();
  });

  it("makes no step for the size the side has already", async () => {
    const { labels, open } = setUp();
    open({ value: { top: "m" } });

    await userEvent.click(picker("Space inside Top").getByRole("menuitemradio", { name: "M" }));

    expect(labels()).toEqual([]);
  });

  it("makes no step, and no Mobile size, for the Desktop's size Mobile shows", async () => {
    const { session, labels, section, open } = setUp();
    // Desktop's M, which Mobile shows as its own.
    open({ value: { top: "m" } });
    const stored = JSON.stringify(section()?.padding);
    session.setViewport("mobile");

    await userEvent.click(picker("Space inside Top").getByRole("menuitemradio", { name: "M" }));

    expect(labels()).toEqual([]);
    expect(JSON.stringify(section()?.padding)).toBe(stored);
  });

  it("sets the size a side has already on the sides added to it, as a step", async () => {
    const { labels, section, open } = setUp();
    open({ value: { top: "m" } });
    const shown = picker("Space inside Top");

    await userEvent.click(shown.getByRole("menuitemradio", { name: "Every Side" }));
    await userEvent.click(shown.getByRole("menuitemradio", { name: "M" }));

    expect(labels()).toEqual(["Changed Section space inside"]);
    expect(section()?.padding).toEqual({ top: "m", right: "m", bottom: "m", left: "m" });
  });

  describe("a side in px (C4a)", () => {
    it("shows it checked as Custom in Simple mode, with no px and no px field", () => {
      const { open } = setUp();
      open({ value: { top: 13 } });

      expect(checked("Space inside Top")).toEqual(["Custom", "This Side"]);
      expect(screen.getByRole("menu").textContent).not.toContain("px");
    });

    it("closes with no step when Custom, checked already, is chosen", async () => {
      const { labels, open } = setUp();
      open({ value: { top: 13 } });

      await userEvent.click(
        picker("Space inside Top").getByRole("menuitemradio", { name: "Custom" }),
      );

      expect(screen.queryByRole("menu")).toBeNull();
      expect(labels()).toEqual([]);
    });

    it("names the px in Advanced mode, and sets px typed in its field as one step", async () => {
      const { labels, section, open } = setUp("advanced");
      open({ value: { top: 13 }, scope: "pair" });

      expect(checked("Space inside Top")).toEqual(["Custom (13 px)", "Top and Bottom"]);
      await userEvent.click(screen.getByRole("menuitem", { name: "Size in px…" }));
      // The menu gives way to a popover in its place, named as it was, its field focused with the
      // side's px: a menu holds only its items.
      expect(screen.queryByRole("menu")).toBeNull();
      const popover = screen.getByRole("dialog", { name: "Space inside Top" });
      const px = screen.getByRole("textbox", { name: "Size in px" });
      expect(popover.contains(px)).toBe(true);
      expect(document.activeElement).toBe(px);
      expect(px).toHaveProperty("value", "13");
      await userEvent.clear(px);
      await userEvent.type(px, "20{Enter}");

      expect(screen.queryByRole("dialog")).toBeNull();
      expect(labels()).toEqual(["Changed Section space inside"]);
      expect(section()?.padding).toEqual({ top: 20, bottom: 20 });
    });

    it("sets the side across to the px this side has, as a step", async () => {
      const { labels, section, open } = setUp("advanced");
      open({ value: { top: 13, bottom: "m" }, scope: "pair" });
      await userEvent.click(screen.getByRole("menuitem", { name: "Size in px…" }));

      await userEvent.clear(screen.getByRole("textbox", { name: "Size in px" }));
      await userEvent.type(screen.getByRole("textbox", { name: "Size in px" }), "13{Enter}");

      expect(labels()).toEqual(["Changed Section space inside"]);
      expect(section()?.padding).toEqual({ top: 13, bottom: 13 });
    });

    it("says how to put a wrong px right, sets nothing, and Esc closes it, back on the grip", async () => {
      const { labels, open, focusGrip } = setUp("advanced");
      open({ value: { top: "m" } });
      await userEvent.click(screen.getByRole("menuitem", { name: "Size in px…" }));

      await userEvent.type(screen.getByRole("textbox", { name: "Size in px" }), "401{Enter}");
      expect(screen.getByText("Use a whole number from 0 to 400.")).toBeTruthy();
      expect(focusGrip).not.toHaveBeenCalled();
      await userEvent.keyboard("{Escape}");

      expect(screen.queryByRole("dialog")).toBeNull();
      expect(labels()).toEqual([]);
      expect(focusGrip).toHaveBeenCalledOnce();
    });

    /** What its px field's description reads, in order. */
    const description = () =>
      (screen.getByRole("textbox", { name: "Size in px" }).getAttribute("aria-describedby") ?? "")
        .split(" ")
        .map((id) => document.getElementById(id)?.textContent)
        .join(" | ");

    it("names the sides Enter sets, in the menu's words, and the px it takes (#1945)", async () => {
      const left = { side: "left", label: "Space inside" } as const;
      for (const [request, sets] of [
        [{ scope: "side" }, "Sets Top"],
        [{ scope: "pair" }, "Sets Top and Bottom"],
        [{ scope: "every" }, "Sets Every Side"],
        [{ scope: "pair", ...left }, "Sets Left and Right"],
      ] as const) {
        const { open } = setUp("advanced");
        open({ value: { top: "m" }, ...request });
        await userEvent.click(screen.getByRole("menuitem", { name: "Size in px…" }));

        expect(screen.getByRole("dialog").textContent).toContain(sets);
        expect(description()).toBe(`${sets} | 0 to 400`);
        cleanup();
      }
    });

    it("shows a wrong px's problem in the range's line, then the range again (#1945)", async () => {
      const { open } = setUp("advanced");
      open({ value: { top: "m" } });
      await userEvent.click(screen.getByRole("menuitem", { name: "Size in px…" }));
      const px = screen.getByRole("textbox", { name: "Size in px" });
      /** The popover's lines after its field: one, whatever it says, so its height stays. */
      const after = () => {
        const lines: string[] = [];
        for (let line = px.nextElementSibling; line !== null; line = line.nextElementSibling) {
          lines.push(line.textContent ?? "");
        }
        return lines;
      };

      expect(after()).toEqual(["0 to 400"]);
      await userEvent.type(px, "401{Enter}");
      expect(after()).toEqual(["Use a whole number from 0 to 400."]);
      expect(description()).toBe("Sets Top | Use a whole number from 0 to 400.");
      await userEvent.type(px, "{Backspace}");
      expect(after()).toEqual(["0 to 400"]);
    });
  });
});
