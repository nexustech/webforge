import { describe, expect, it } from "vitest";
import { optionsOf } from "./components.js";

describe("optionsOf (#1975, #2578)", () => {
  it("labels each value by its key in the catalogue, in the values' order", () => {
    expect(optionsOf("field.look.case.", ["normal", "uppercase", "lowercase"] as const)).toEqual([
      { label: "As typed", value: "normal" },
      { label: "CAPITALS", value: "uppercase" },
      { label: "lower case", value: "lowercase" },
    ]);
  });

  it("takes only keys the catalogue has, from a prefix ending in a dot", () => {
    // Types only: each of these would label an option with a key that isn't there.
    const wrong = () => [
      // @ts-expect-error: a value with no key under the prefix.
      optionsOf("field.look.case.", ["normal", "shouting"] as const),
      // @ts-expect-error: a prefix that no key starts.
      optionsOf("field.look.nothing.", ["normal"] as const),
      // @ts-expect-error: a prefix without its dot, which `pnpm ui-strings` wouldn't count.
      optionsOf("field.look.case", [".normal"] as const),
    ];
    expect(wrong).toBeTypeOf("function");
  });
});
