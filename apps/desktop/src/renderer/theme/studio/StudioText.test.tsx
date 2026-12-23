// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { DEFAULT_THEME } from "@webforge/model";
import { afterEach, describe, expect, it } from "vitest";
import { StudioText } from "./StudioText.js";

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
});
