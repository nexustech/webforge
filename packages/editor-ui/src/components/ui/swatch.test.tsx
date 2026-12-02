import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Swatch } from "./swatch.js";

afterEach(cleanup);

describe("Swatch (#1822)", () => {
  it("is found by data-swatch, with the raised edge, and drawn as it is in high contrast", () => {
    const { container } = render(<Swatch colour="oklch(100% 0 0)" className="size-4" />);
    const swatch = container.querySelector<HTMLElement>("[data-swatch]");
    expect(swatch?.classList).toContain("border-control-edge-raised");
    expect(swatch?.classList).toContain("forced-color-adjust-none");
    expect(swatch?.classList).toContain("size-4");
    expect(swatch?.style.getPropertyValue("--swatch")).toBe("oklch(100% 0 0)");
    expect(swatch?.classList).toContain("bg-(--swatch)");
    expect(swatch?.getAttribute("aria-hidden")).toBe("true");
  });

  it("marks a choice with no colour with a dashed edge and a slash, never a white fill", () => {
    const { container } = render(<Swatch />);
    const swatch = container.querySelector<HTMLElement>("[data-swatch]");
    expect(swatch?.classList).toContain("border-dashed");
    expect(swatch?.classList).toContain("swatch-none");
    expect(swatch?.classList).not.toContain("bg-(--swatch)");
    expect(swatch?.style.getPropertyValue("--swatch")).toBe("");
  });

  it("shows the way to choose a colour not chosen yet with a plus, not the mark for none", () => {
    const { container } = render(<Swatch empty="choose" />);
    const swatch = container.querySelector<HTMLElement>("[data-swatch]");
    expect(swatch?.classList).not.toContain("swatch-none");
    expect(swatch?.classList).not.toContain("border-dashed");
    expect(swatch?.classList).toContain("border-control-edge-raised");
    expect(swatch?.querySelector("svg")).not.toBeNull();
    expect(swatch?.getAttribute("aria-hidden")).toBe("true");
  });

  it("is round or square", () => {
    const { container } = render(
      <>
        <Swatch colour="red" shape="round" />
        <Swatch colour="red" />
      </>,
    );
    const [round, square] = container.querySelectorAll<HTMLElement>("[data-swatch]");
    expect(round?.classList).toContain("rounded-full");
    expect(square?.classList).toContain("rounded-sm");
  });

  it("reads out text drawn on it, such as an image palette's role name", () => {
    render(
      <ul aria-label="Proposal">
        <li>
          <Swatch colour="oklch(45% 0.24 277.023)">Brand</Swatch>
        </li>
      </ul>,
    );
    // In the accessibility tree: not inside anything hidden from it.
    expect(screen.getByRole("listitem").textContent).toBe("Brand");
    expect(screen.getByText("Brand").closest("[aria-hidden='true']")).toBeNull();
  });
});
