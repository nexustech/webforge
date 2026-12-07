import { describe, expect, it } from "vitest";
import { pageOf, renderComponent } from "../component-test-kit.test-helper.js";

/** The cards section `type` draws with its defaults in `variant`, by their classes. */
function cards(type: string, variant: string): string[] {
  const doc = pageOf(renderComponent(type, { id: "s", variant }));
  return [...doc.querySelectorAll(".wf-card")].map((card) => card.className);
}

describe("cards (2.13d)", () => {
  it.each(["Features", "Stats", "Team", "Testimonials"])(
    "marks %s's cards, flat on the second surface, for the theme's card style",
    (type) => {
      const marked = cards(type, "cards");

      expect(marked.length).toBeGreaterThan(0);
      for (const classes of marked) expect(classes).toContain("bg-base-200");
    },
  );

  it("marks nothing in layouts without cards", () => {
    expect(cards("Features", "centred")).toEqual([]);
    expect(cards("Stats", "split")).toEqual([]);
    expect(cards("Team", "round")).toEqual([]);
    expect(cards("Testimonials", "large")).toEqual([]);
  });
});
