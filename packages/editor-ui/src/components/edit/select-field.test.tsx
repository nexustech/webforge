import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui/tooltip.js";
import { SelectField } from "./select-field.js";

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

function drawn(value: string | undefined = "page") {
  const { container } = render(
    <TooltipProvider>
      <SelectField
        id="colours"
        labelId="colours-label"
        field={{
          kind: "select",
          label: "Colours",
          options: [
            { label: "Page colours", value: "page" },
            { label: "Reversed", value: "inverse" },
          ],
        }}
        value={value}
        onChange={() => undefined}
        onCommit={() => undefined}
      />
    </TooltipProvider>,
  );
  const select = container.querySelector("select");
  if (select === null) throw new Error("No select drawn");
  return select;
}

describe("SelectField's choice cut short (#1781)", () => {
  it("shows the choice whole in a tooltip when its select is too narrow for it", () => {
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

  it("measures the first choice, which the select shows, when nothing is chosen", () => {
    // An unset Size shows "Same as theme", its first option, not an empty choice.
    laidOut(120);
    expect(drawn(undefined).getAttribute("data-tooltip-text")).toBe("Page colours");
  });

  it("has none where nothing can measure", () => {
    expect(drawn().getAttribute("data-tooltip-text")).toBeNull();
  });
});
