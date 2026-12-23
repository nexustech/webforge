// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { CutText } from "./cut-text.js";
import { TooltipProvider } from "./tooltip.js";

afterEach(cleanup);

/** Lays `element` out as a test's page can't: `scrollWidth` wide in a box `clientWidth` wide. */
function laidOut(element: HTMLElement, scrollWidth: number, clientWidth: number) {
  Object.defineProperty(element, "scrollWidth", { configurable: true, value: scrollWidth });
  Object.defineProperty(element, "clientWidth", { configurable: true, value: clientWidth });
}

const NAME = "Hightown Plumbing, Heating and Bathrooms";

describe("CutText (#2746)", () => {
  it("cuts its text with an ellipsis, saying it whole in a tooltip only while it's cut", async () => {
    render(
      <TooltipProvider delayDuration={0}>
        <CutText text={NAME} className="min-w-0" />
        <CutText text="Rosa's Bakery" />
      </TooltipProvider>,
    );
    const cut = screen.getByText(NAME);
    expect(cut.className).toBe("truncate min-w-0");
    // What the visual suite's cut-text check reads (#1731).
    expect(cut.getAttribute("data-tooltip-text")).toBe(NAME);
    laidOut(cut, 400, 200);

    await userEvent.hover(screen.getByText("Rosa's Bakery"));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryByRole("tooltip")).toBeNull();
    await userEvent.hover(cut);
    expect((await screen.findByRole("tooltip")).textContent).toBe(NAME);
  });

  it("shows its children in place of its text, the tooltip still saying its text", () => {
    render(
      <CutText text="Shop Heading">
        Shop <span>Heading</span>
      </CutText>,
    );
    const shown = screen.getByText("Shop", { exact: false });
    expect(shown.textContent).toBe("Shop Heading");
    expect(shown.getAttribute("data-tooltip-text")).toBe("Shop Heading");
  });

  it("opens on the keyboard's focus of the control round it, while it's cut (#1731)", async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider delayDuration={0}>
        <button type="button">
          <CutText text={NAME} />
        </button>
      </TooltipProvider>,
    );
    laidOut(screen.getByText(NAME), 400, 200);
    await user.tab();
    expect((await screen.findByRole("tooltip")).textContent).toBe(NAME);
  });
});
