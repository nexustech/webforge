// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { GripPicker as GripPickerRequest } from "@webforge/engine";
import { createFakeEngine } from "@webforge/test-utils/renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sessionWith } from "../testing/fixtures.js";
import { currentPage } from "./editor-session.js";
import { changeField } from "./field-change.js";
import { GripPicker } from "./GripPicker.js";

afterEach(cleanup);

function setUp() {
  const session = sessionWith();
  const engine = createFakeEngine();
  const flush = vi.fn();
  const focusGrip = vi.fn();
  render(<GripPicker engine={engine} session={session} flush={flush} />);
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
});
