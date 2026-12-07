import { namesOf } from "@webforge/tools/lib/names";
import { describe, expect, it } from "vitest";

// The names `pnpm scaffold` and `pnpm new-component` give what they write (#1985).

const KIND = { what: "a component type", example: "PriceList" } as const;

describe("namesOf", () => {
  it("names something after its PascalCase name", () => {
    expect(namesOf("OpeningTimes", KIND)).toEqual({
      pascal: "OpeningTimes",
      file: "opening-times",
      camel: "openingTimes",
      label: "Opening times",
    });
    expect(namesOf("Badge", KIND)).toEqual({
      pascal: "Badge",
      file: "badge",
      camel: "badge",
      label: "Badge",
    });
  });

  it("refuses a name that isn't PascalCase, saying what it should be", () => {
    for (const bad of ["openingTimes", "Opening-Times", "Opening Times", "price list", ""]) {
      expect(namesOf(bad, KIND), bad).toBe(
        `"${bad}" isn't a component type: use PascalCase, such as PriceList`,
      );
    }
  });
});
