import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SwatchField } from "./swatch-field.js";

afterEach(cleanup);

describe("SwatchField's swatches (#1786)", () => {
  it("gives every swatch the raised control edge, a colour's as much as one with none", () => {
    const { container } = render(
      <SwatchField
        id="colour"
        labelId="colour-label"
        value="base-100"
        onChoose={() => undefined}
        options={[
          { value: "default", label: "Same as theme" },
          { value: "base-100", label: "Surface", colour: "oklch(100% 0 0)" },
          { value: "primary", label: "Brand", colour: "oklch(45% 0.24 277.023)" },
        ]}
      />,
    );
    const swatches = [...container.querySelectorAll<HTMLElement>("[data-swatch]")];
    expect(swatches).toHaveLength(3);
    for (const swatch of swatches) {
      // At 3:1 against the list: Surface, white on a white list, is still a swatch.
      expect(swatch.classList).toContain("border-control-edge-raised");
      expect(swatch.classList).not.toContain("border-transparent");
    }
    // A colour fills its swatch; the one without a colour stays an outline.
    expect(swatches.map((swatch) => swatch.classList.contains("bg-(--swatch)"))).toEqual([
      false,
      true,
      true,
    ]);
  });
});
