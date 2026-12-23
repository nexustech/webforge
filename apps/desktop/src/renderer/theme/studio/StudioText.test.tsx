// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DEFAULT_THEME } from "@webforge/model";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioText } from "./StudioText.js";
import { STUDIO_SETTINGS } from "./studio-settings.js";

afterEach(cleanup);

/** Each select's options, as value and words: a row's size, weight and line height, then links. */
function selects() {
  render(<StudioText theme={DEFAULT_THEME} onStep={() => undefined} onToken={() => undefined} />);
  return screen
    .getAllByRole("combobox")
    .map((select) =>
      [...select.querySelectorAll("option")].map((option) => [option.value, option.textContent]),
    );
}

describe("Theme Studio's text lists, each value labelled by its key (#2586)", () => {
  it("offers a text style's weights and line heights, lightest and tightest first", () => {
    const [, weights, leadings] = selects();
    expect(weights).toEqual([
      ["300", "Light"],
      ["400", "Regular"],
      ["500", "Medium"],
      ["600", "Semibold"],
      ["700", "Bold"],
      ["800", "Extra bold"],
    ]);
    expect(leadings).toEqual([
      ["tight", "Tight"],
      ["normal", "Normal"],
      ["relaxed", "Relaxed"],
    ]);
  });

  it("offers the links' underline, always or on hover only", () => {
    expect(selects().at(-1)).toEqual([
      ["always", "Always"],
      ["hover", "On hover only"],
    ]);
  });

  it("draws a cell for each of the text tab's settings, in their order, and nothing else (5.57)", () => {
    const { container } = render(
      <StudioText theme={DEFAULT_THEME} onStep={() => undefined} onToken={() => undefined} />,
    );
    const drawn = [...container.querySelectorAll("[data-setting]")].map((each) =>
      each.getAttribute("data-setting"),
    );
    expect(drawn).toEqual(STUDIO_SETTINGS.text.map((setting) => setting.id));
    // Each cell holds its select: a row's size, weight and line height, then links.
    expect(screen.getAllByRole("combobox")).toHaveLength(drawn.length);
  });

  it("changes the part of the style its cell is for", () => {
    const onStep = vi.fn();
    const { container } = render(
      <StudioText theme={DEFAULT_THEME} onStep={onStep} onToken={() => undefined} />,
    );
    const select = (id: string) => {
      const found = container.querySelector(`[data-setting="${id}"] select`);
      if (!(found instanceof HTMLSelectElement)) throw new Error(`no select for ${id}`);
      return found;
    };
    fireEvent.change(select("typeScale.h2.weight"), { target: { value: "600" } });
    fireEvent.change(select("typeScale.small.leading"), { target: { value: "relaxed" } });
    fireEvent.change(select("typeScale.body.size"), { target: { value: "lg" } });
    expect(onStep.mock.calls).toEqual([
      ["h2", { weight: 600 }],
      ["small", { leading: "relaxed" }],
      ["body", { size: "lg" }],
    ]);
  });
});
