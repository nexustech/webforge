// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { GripPicker as GripPickerRequest } from "@webforge/engine";
import { createFakeEngine } from "@webforge/test-utils/renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sessionWith } from "../testing/fixtures.js";
import { currentPage } from "./editor-session.js";
import { GripPicker, scopeOf, sidesOf } from "./GripPicker.js";

afterEach(cleanup);

function setUp() {
  const session = sessionWith();
  const engine = createFakeEngine();
  const flush = vi.fn();
  const focusGrip = vi.fn();
  render(<GripPicker engine={engine} session={session} flush={flush} />);
  const labels = () => session.history.entries().map((entry) => entry.label);
  const section = () => currentPage(session)?.doc.content[0]?.props;
  const open = (request: Partial<GripPickerRequest> = {}) =>
    act(() =>
      engine.pickAtGrip({
        nodeId: "section-1",
        field: "padding",
        side: "top",
        chosen: ["top"],
        value: section()?.padding,
        x: 200,
        y: 120,
        width: 24,
        height: 28,
        focusGrip,
        ...request,
      }),
    );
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

    expect(checked("Space inside Top")).toEqual(["M", "This side"]);
    await userEvent.click(picker("Space inside Top").getByRole("menuitemradio", { name: "L" }));

    expect(screen.queryByRole("menu")).toBeNull();
    expect(labels()).toEqual(["Changed Section space inside on Mobile"]);
    expect(flush).toHaveBeenCalled();
    expect(JSON.stringify(section()?.padding)).toContain('"top":"l"');
  });

  it("starts its sides at what the keys held chose, and sets those sides", async () => {
    const { labels, section, open } = setUp();
    open({ side: "left", chosen: ["left", "right"], value: { top: "m", bottom: "m" } });
    const shown = picker("Space inside Left");

    expect(checked("Space inside Left")).toEqual(["Default", "Left and right"]);
    // Choosing the sides keeps it open, for the size.
    await userEvent.click(shown.getByRole("menuitemradio", { name: "Every side" }));
    await userEvent.click(shown.getByRole("menuitemradio", { name: "S" }));

    expect(labels()).toEqual(["Changed Section space inside"]);
    expect(section()?.padding).toEqual({ top: "s", right: "s", bottom: "s", left: "s" });
  });

  it("offers a margin's two sides only, and Default unsets the side", async () => {
    const { session, labels, open } = setUp();
    open({ nodeId: "heading-1", field: "margin", side: "bottom", value: { bottom: "l" } });
    const shown = picker("Space outside Bottom");

    expect(
      shown
        .getAllByRole("menuitemradio")
        .slice(-2)
        .map((item) => item.textContent),
    ).toEqual(["This side", "Top and bottom"]);
    await userEvent.click(shown.getByRole("menuitemradio", { name: "Default" }));

    expect(labels()).toEqual(["Changed Heading space outside"]);
    session.history.undo();
  });

  it("closes on Esc with nothing changed, the focus back on the canvas and its grip", async () => {
    const { labels, open, focusGrip } = setUp();
    const canvas = document.createElement("button");
    document.body.append(canvas);
    canvas.focus();
    open({ value: { top: "m" } });

    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("menu")).toBeNull();
    expect(labels()).toEqual([]);
    expect(document.activeElement).toBe(canvas);
    expect(focusGrip).toHaveBeenCalledOnce();
    canvas.remove();
  });

  it("makes no step for the size the side has already", async () => {
    const { labels, open } = setUp();
    open({ value: { top: "m" } });

    await userEvent.click(picker("Space inside Top").getByRole("menuitemradio", { name: "M" }));

    expect(labels()).toEqual([]);
  });

  it("sets the size a side has already on the sides added to it, as a step", async () => {
    const { labels, section, open } = setUp();
    open({ value: { top: "m" } });
    const shown = picker("Space inside Top");

    await userEvent.click(shown.getByRole("menuitemradio", { name: "Every side" }));
    await userEvent.click(shown.getByRole("menuitemradio", { name: "M" }));

    expect(labels()).toEqual(["Changed Section space inside"]);
    expect(section()?.padding).toEqual({ top: "m", right: "m", bottom: "m", left: "m" });
  });

  it("reads its sides from the keys held, and the sides back from them", () => {
    const all = ["top", "right", "bottom", "left"] as const;

    expect(scopeOf(["top"], all)).toBe("side");
    expect(scopeOf(["top", "bottom"], all)).toBe("pair");
    expect(scopeOf(all, all)).toBe("every");
    expect(scopeOf(["top", "bottom"], ["top", "bottom"])).toBe("pair");
    expect(sidesOf("pair", "right", all)).toEqual(["right", "left"]);
    expect(sidesOf("pair", "top", ["top"])).toEqual(["top"]);
    expect(sidesOf("every", "top", ["top", "bottom"])).toEqual(["top", "bottom"]);
  });
});
