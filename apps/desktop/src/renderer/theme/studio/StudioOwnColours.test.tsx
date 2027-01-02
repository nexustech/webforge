// @vitest-environment happy-dom

import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { finishTyping } from "@webforge/editor-ui";
import { atLevel } from "@webforge/editor-ui/simple-mode";
import type { OwnColor } from "@webforge/model";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioOwnColours, type StudioOwnColoursProps } from "./StudioOwnColours.js";

afterEach(cleanup);

const SKY: OwnColor = { id: "csky", name: "Sky", color: { l: 0.7, c: 0.12, h: 230 } };
const SEA: OwnColor = { id: "csea", name: "Sea", color: { l: 0.5, c: 0.1, h: 200 } };

function shownProps(
  colors: readonly OwnColor[],
  uses: (id: string) => number = () => 0,
): StudioOwnColoursProps {
  return {
    colors,
    startColor: { l: 0.5, c: 0.2, h: 30 },
    onAdd: vi.fn(),
    onRename: vi.fn(),
    onSetColor: vi.fn(),
    usesOf: vi.fn(uses),
    onDelete: vi.fn(),
  };
}

function shown(colors: readonly OwnColor[], uses: (id: string) => number = () => 0) {
  const props = shownProps(colors, uses);
  const view = render(<StudioOwnColours {...props} />);
  const rerender = (next: readonly OwnColor[]) =>
    view.rerender(<StudioOwnColours {...props} colors={next} />);
  return { props, rerender, user: userEvent.setup() };
}

describe("Theme Studio's list of your colours (TC-1b, #1218)", () => {
  it("names a colour's delete in a tooltip, as an icon-only control (UI rules §8.4, #1743)", async () => {
    const { user } = shown([SKY]);
    await user.hover(screen.getByRole("button", { name: "Delete “Sky”" }));
    expect((await screen.findByRole("tooltip")).textContent).toBe("Delete “Sky”");
  });

  it("adds a colour named for its place, and renames one when its name is left", async () => {
    // The first name no colour has: here "Colour 1" is taken, "Colour 2" not.
    const { props, user } = shown([SKY, { ...SEA, name: "Colour 1" }]);
    await user.click(screen.getByRole("button", { name: "Add a Colour" }));
    expect(props.onAdd).toHaveBeenCalledWith("Colour 2", props.startColor);

    const name = screen.getByRole("textbox", { name: "Sky: its name" });
    await user.clear(name);
    await user.type(name, "Morning sky{Enter}");
    expect(props.onRename).toHaveBeenCalledWith("csky", "Morning sky");
  });

  it("keeps a name still being typed as the site is saved, and goes on being typed in (#3261)", async () => {
    const { props, user, rerender } = shown([SKY]);
    const name = () => screen.getByRole("textbox", { name: /its name$/ }) as HTMLInputElement;
    await user.type(name(), " at ");
    act(() => void finishTyping({ leaving: false }));
    expect(props.onRename).toHaveBeenCalledExactlyOnceWith("csky", "Sky at");

    // Renamed, once a version has been saved: the box stays, with its focus and its space.
    rerender([{ ...SKY, name: "Sky at" }]);
    expect(name().value).toBe("Sky at ");
    expect(document.activeElement).toBe(name());
    await user.type(name(), "dawn");
    await user.tab();
    expect(props.onRename).toHaveBeenLastCalledWith("csky", "Sky at dawn");
    // Shown until the colour has it, then as Undo leaves it.
    expect(name().value).toBe("Sky at dawn");
    rerender([{ ...SKY, name: "Sky at dawn" }]);
    rerender([SKY]);
    expect(name().value).toBe("Sky");
  });

  it("keeps no empty name: the box goes back to the colour's once it's left (#3261)", async () => {
    const { props, user } = shown([SKY]);
    const name = screen.getByRole("textbox", { name: "Sky: its name" }) as HTMLInputElement;
    await user.clear(name);
    act(() => void finishTyping({ leaving: true }));
    expect(name.value).toBe("");
    await user.tab();
    expect(name.value).toBe("Sky");
    expect(props.onRename).not.toHaveBeenCalled();
  });

  it("deletes a colour nobody uses at once, and asks about one in use", async () => {
    const { props, user } = shown([SKY, SEA], (id) => (id === "csky" ? 3 : 0));
    await user.click(screen.getByRole("button", { name: "Delete “Sea”" }));
    expect(props.onDelete).toHaveBeenCalledWith("csea", { kind: "oneOff" });

    await user.click(screen.getByRole("button", { name: "Delete “Sky”" }));
    const ask = within(await screen.findByRole("alertdialog", { name: "Delete “Sky”?" }));
    expect(ask.getByText(/used 3 times/)).toBeDefined();
    await user.click(ask.getByRole("button", { name: "Use That Colour" }));
    expect(props.onDelete).toHaveBeenLastCalledWith("csky", { kind: "replace", to: "csea" });
  });

  it("keeps each use as a one-off when asked, and offers only that with no other colour", async () => {
    const { props, user } = shown([SKY], () => 1);
    await user.click(screen.getByRole("button", { name: "Delete “Sky”" }));
    const ask = within(await screen.findByRole("alertdialog", { name: "Delete “Sky”?" }));
    expect(ask.queryByRole("button", { name: "Use That Colour" })).toBeNull();
    await user.click(ask.getByRole("button", { name: "Keep Each as It Looks" }));
    expect(props.onDelete).toHaveBeenCalledWith("csky", { kind: "oneOff" });
  });

  it("says under a colour where it's hardest to read as text", () => {
    const props: StudioOwnColoursProps = {
      colors: [SKY, SEA],
      startColor: SKY.color,
      onAdd: vi.fn(),
      onRename: vi.fn(),
      onSetColor: vi.fn(),
      usesOf: vi.fn(() => 0),
      onDelete: vi.fn(),
      issues: [
        { palette: "colors", id: "csky", background: "base-200", ratio: 2.61, required: 3 },
        { palette: "inverse", id: "csky", background: "base-100", ratio: 1.94, required: 3 },
      ],
    };
    const items = () =>
      within(screen.getByRole("list", { name: "Your colours" })).getAllByRole("listitem");
    // With the ratio in either mode (TS-20, UI rules §8.3).
    for (const level of ["simple", "advanced"] as const) {
      render(<StudioOwnColours {...props} />, { wrapper: atLevel(level) });
      expect(items()[0]?.textContent).toContain(
        "As text, hard to read on Surface in reversed sections: 1.9:1, needs 3:1",
      );
      expect(items()[1]?.textContent).not.toContain("hard to read");
      cleanup();
    }
  });

  it("finds a colour by name in a long list", async () => {
    const colors = Array.from({ length: 8 }, (_, n) => ({
      ...SKY,
      id: `c${n}x`,
      name: `Tone ${n}`,
    }));
    const { user } = shown([...colors, { ...SEA, name: "Harbour blue" }]);
    await user.type(screen.getByRole("searchbox", { name: "Find a colour by name" }), "harbour");
    const list = within(screen.getByRole("list", { name: "Your colours" }));
    expect(list.getAllByRole("listitem")).toHaveLength(1);
    expect(list.getByRole("textbox", { name: "Harbour blue: its name" })).toBeDefined();
  });

  it("shows every colour again once the list is too short for its search", async () => {
    const colors = Array.from({ length: 6 }, (_, n) => ({
      ...SKY,
      id: `c${n}x`,
      name: `Tone ${n}`,
    }));
    const props = { ...shownProps(colors) };
    const { rerender } = render(<StudioOwnColours {...props} />);
    await userEvent.type(screen.getByRole("searchbox"), "tone 0");
    expect(screen.getAllByRole("listitem")).toHaveLength(1);

    // One deleted: five, no search box, and no search left hiding four of them.
    rerender(<StudioOwnColours {...props} colors={colors.slice(1)} />);
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
  });
});
