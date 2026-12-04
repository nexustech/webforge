// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BoxField } from "./box-field.js";
import { EditorLevelProvider } from "./editor-level.js";

afterEach(cleanup);

const tokens = ["None", "S", "M", "L", "XL"].map((label) => ({
  label,
  value: label.toLowerCase(),
}));
const sides = ["Top", "Bottom"].map((label) => ({ label, value: label.toLowerCase() }));

/** A Space inside field of `value`, at `level`, reporting each change. */
function setUp(value: unknown, level: "simple" | "advanced" = "simple") {
  const onChange = vi.fn();
  const onCommit = vi.fn();
  render(
    <EditorLevelProvider level={level}>
      <span id="label">Space inside</span>
      <BoxField
        id="padding"
        labelId="label"
        field={{ kind: "box", label: "Space inside", options: tokens, sides }}
        value={value}
        onChange={onChange}
        onCommit={onCommit}
      />
    </EditorLevelProvider>,
  );
  return { onChange, onCommit };
}

const pressed = () =>
  screen
    .getAllByRole("radio")
    .filter((item) => item.getAttribute("aria-checked") === "true")
    .map((item) => item.textContent);

describe("BoxField, a side in px (C4a, #1830)", () => {
  it("shows px as Custom in Simple mode, with no px and no px field (UI rules §8.3)", () => {
    setUp({ top: 13, bottom: 13 });

    expect(pressed()).toEqual(["Custom"]);
    expect(document.body.textContent).not.toContain("px");
    expect(screen.queryByLabelText(/Size in px/)).toBeNull();
  });

  it("replaces px with a size chosen, as one change", async () => {
    const { onChange, onCommit } = setUp({ top: 13, bottom: 13 });

    await userEvent.click(screen.getByRole("radio", { name: "M" }));

    expect(onChange).toHaveBeenLastCalledWith({ top: "m", bottom: "m" });
    expect(onCommit).toHaveBeenCalledOnce();
  });

  it("sets nothing when Custom, pressed already, is chosen", async () => {
    const { onChange } = setUp({ top: 13, bottom: 13 });

    await userEvent.click(screen.getByRole("radio", { name: "Custom" }));

    expect(onChange).not.toHaveBeenCalled();
  });

  it("shows no Custom for sizes", () => {
    setUp({ top: "m", bottom: "m" });

    expect(screen.queryByRole("radio", { name: /Custom/ })).toBeNull();
  });

  it("names the px and takes a typed px in Advanced mode, for every side at once", async () => {
    const { onChange, onCommit } = setUp({ top: 13, bottom: 13 }, "advanced");

    expect(pressed()).toEqual(["Custom (13 px)"]);
    const px = screen.getByLabelText(/Size in px/);
    expect(px).toHaveProperty("value", "13");
    await userEvent.clear(px);
    await userEvent.type(px, "20{Enter}");

    expect(onChange).toHaveBeenLastCalledWith({ top: 20, bottom: 20 });
    expect(onCommit).toHaveBeenCalledOnce();
  });

  it("takes px for one side of sides that differ, each field named by its side", async () => {
    const { onChange } = setUp({ top: "l", bottom: "s" }, "advanced");
    const top = screen.getByRole("textbox", { name: "Space inside Top Size in px" });
    expect(screen.getByRole("textbox", { name: "Space inside Bottom Size in px" })).toBeTruthy();

    await userEvent.type(top, "7{Enter}");

    expect(onChange).toHaveBeenLastCalledWith({ top: 7, bottom: "s" });
  });

  it("makes no change for px the sides hold already", async () => {
    const { onChange, onCommit } = setUp({ top: 13, bottom: 13 }, "advanced");

    await userEvent.type(screen.getByLabelText(/Size in px/), "{Enter}");

    expect(onChange).not.toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("says how to put a wrong px right, and sets nothing (UI rules §8.1)", async () => {
    const { onChange } = setUp({ top: "m", bottom: "m" }, "advanced");
    const px = screen.getByLabelText(/Size in px/);

    for (const typed of ["401", "1.5", "-1"]) {
      await userEvent.clear(px);
      await userEvent.type(px, `${typed}{Enter}`);

      expect(px.getAttribute("aria-invalid")).toBe("true");
      expect(screen.getByText("Use a whole number from 0 to 400.").id).toBe(
        px.getAttribute("aria-describedby"),
      );
    }
    expect(onChange).not.toHaveBeenCalled();
    // Typing again takes the message away.
    await userEvent.type(px, "{Backspace}");
    expect(screen.queryByText("Use a whole number from 0 to 400.")).toBeNull();
  });

  it("shows no range under its px fields: the field's help line says it once (#1945)", () => {
    setUp({ top: "l", bottom: "s" }, "advanced");

    expect(screen.getAllByRole("textbox")).toHaveLength(2);
    expect(screen.queryByText("0 to 400")).toBeNull();
    for (const px of screen.getAllByRole("textbox")) {
      expect(px.getAttribute("aria-describedby") ?? "").not.toContain("hint");
    }
  });

  it("drops what was typed on Esc, its message too, so leaving then sets nothing", async () => {
    const { onChange, onCommit } = setUp({ top: 13, bottom: 13 }, "advanced");
    const px = screen.getByLabelText(/Size in px/);

    await userEvent.clear(px);
    await userEvent.type(px, "401{Enter}");
    await userEvent.type(px, "{Escape}");
    expect(px).toHaveProperty("value", "13");
    expect(screen.queryByText("Use a whole number from 0 to 400.")).toBeNull();
    await userEvent.clear(px);
    await userEvent.type(px, "50{Escape}");
    await userEvent.tab();

    expect(px).toHaveProperty("value", "13");
    expect(onChange).not.toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("lets the app's shortcuts have their keys, as any field in the panel does", async () => {
    setUp({ top: 13, bottom: 13 }, "advanced");
    const heard: string[] = [];
    const listen = (event: KeyboardEvent) => heard.push(event.key);
    window.addEventListener("keydown", listen);

    await userEvent.type(screen.getByLabelText(/Size in px/), "{Control>}s{/Control}");
    window.removeEventListener("keydown", listen);

    expect(heard).toContain("s");
  });

  it("drops a wrong px and its message when the value changes, as Undo changes it", async () => {
    const field = { kind: "box", label: "Space inside", options: tokens, sides } as const;
    const drawn = (value: unknown) => (
      <EditorLevelProvider level="advanced">
        <span id="label">Space inside</span>
        <BoxField
          id="padding"
          labelId="label"
          field={field}
          value={value}
          onChange={vi.fn()}
          onCommit={vi.fn()}
        />
      </EditorLevelProvider>
    );
    const { rerender } = render(drawn({ top: 13, bottom: 13 }));
    await userEvent.clear(screen.getByLabelText(/Size in px/));
    await userEvent.type(screen.getByLabelText(/Size in px/), "401{Enter}");
    expect(screen.getByText("Use a whole number from 0 to 400.")).toBeTruthy();

    rerender(drawn({ top: 20, bottom: 20 }));

    expect(screen.queryByText("Use a whole number from 0 to 400.")).toBeNull();
    expect(screen.getByLabelText(/Size in px/)).toHaveProperty("value", "20");
    expect(screen.getByLabelText(/Size in px/).getAttribute("aria-invalid")).toBeNull();
  });

  it("sets a px typed as the focus leaves it, and nothing for px it holds already", async () => {
    const { onChange } = setUp({ top: 13, bottom: 13 }, "advanced");
    const px = screen.getByLabelText(/Size in px/);

    await userEvent.click(px);
    await userEvent.tab();
    expect(onChange).not.toHaveBeenCalled();

    await userEvent.clear(px);
    await userEvent.type(px, "30");
    await userEvent.tab();
    expect(onChange).toHaveBeenLastCalledWith({ top: 30, bottom: 30 });
  });
});
