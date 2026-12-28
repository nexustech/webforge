import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Select, type SelectGroup, type SelectOption } from "./select.js";
import { TooltipProvider } from "./tooltip.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/**
 * happy-dom lays nothing out and has no canvas: the select is `width` px wide, and a canvas
 * measures 8 px a character, so a test can say what's cut.
 */
function laidOut(width: number) {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(width);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    font: "",
    measureText: (text: string) => ({ width: text.length * 8 }),
  } as unknown as CanvasRenderingContext2D);
}

const COLOURS: readonly SelectOption[] = [
  { label: "Page colours", value: "page" },
  { label: "Reversed", value: "inverse" },
];

function drawn(
  value = "page",
  options: readonly (SelectOption | SelectGroup)[] = COLOURS,
  onChange: (value: string) => void = () => undefined,
) {
  render(
    <TooltipProvider>
      <Select
        aria-label="Colours"
        options={options}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    </TooltipProvider>,
  );
  return screen.getByRole("combobox", { name: "Colours" });
}

describe("Select's choice cut short (#1781, #2000)", () => {
  it("shows the choice whole in a tooltip when the select is too narrow for it", () => {
    // "Page colours" is 96 px; 36 px of the select's own leave 84.
    laidOut(120);
    const select = drawn();
    expect(select.getAttribute("data-tooltip-text")).toBe("Page colours");
    // Its ellipsis says there's more.
    expect(select.classList).toContain("text-ellipsis");
  });

  it("has no tooltip while the choice fits", () => {
    laidOut(140);
    expect(drawn().getAttribute("data-tooltip-text")).toBeNull();
  });

  it("says what it's for in its tooltip, and a cut choice under that", async () => {
    laidOut(120);
    const user = userEvent.setup();
    for (const [value, tip, marked] of [
      ["inverse", "Colours", "Colours"],
      ["page", "Colours Page colours", "Page colours"],
    ] as const) {
      render(
        <TooltipProvider delayDuration={0}>
          <Select tooltip="Colours" options={COLOURS} value={value} onChange={() => undefined} />
        </TooltipProvider>,
      );
      await user.hover(screen.getByRole("combobox"));
      expect((await screen.findByRole("tooltip")).textContent).toBe(tip);
      // What the checks for cut text read.
      expect(screen.getByRole("combobox").getAttribute("data-tooltip-text")).toBe(marked);
      cleanup();
    }
  });

  it("measures the first choice, which the select shows, when the value matches none", () => {
    // An unset Size shows "Same as theme", its first option, not an empty choice.
    laidOut(120);
    expect(drawn("gone").getAttribute("data-tooltip-text")).toBe("Page colours");
  });

  it("shows the choice it measured when the value matches none, whatever the choices' values", () => {
    // Were the select given "", it would show "Same as theme" while "Small" was measured.
    laidOut(60);
    const select = drawn("gone", [
      { label: "Small", value: "sm" },
      { label: "Same as theme", value: "" },
    ]);
    expect(select).toHaveProperty("value", "sm");
    expect(select.getAttribute("data-tooltip-text")).toBe("Small");
  });

  it("has none where nothing can measure", () => {
    expect(drawn().getAttribute("data-tooltip-text")).toBeNull();
  });
});

describe("Select's choices (#2000)", () => {
  it("draws groups as option groups, and measures a grouped choice", () => {
    laidOut(120);
    const select = drawn("hero", [
      { group: "Sections", options: [{ label: "Hero with picture", value: "hero" }] },
      { group: "Elements", options: [{ label: "Button", value: "button" }] },
    ]);
    const groups = [...select.querySelectorAll("optgroup")].map((group) => group.label);
    expect(groups).toEqual(["Sections", "Elements"]);
    expect(select).toHaveProperty("value", "hero");
    expect(select.getAttribute("data-tooltip-text")).toBe("Hero with picture");
  });

  it("reports the option chosen", async () => {
    const onChange = vi.fn();
    const select = drawn("page", COLOURS, onChange);
    await userEvent.setup().selectOptions(select, "inverse");
    expect(onChange).toHaveBeenCalledWith("inverse");
  });

  it("takes the select's own props, and a class after its own", () => {
    render(<Select aria-label="Size" options={COLOURS} value="page" disabled className="w-24" />);
    const select = screen.getByRole("combobox", { name: "Size" });
    expect(select).toHaveProperty("disabled", true);
    expect(select.classList).toContain("w-24");
    expect(select.classList).not.toContain("w-full");
  });
});
