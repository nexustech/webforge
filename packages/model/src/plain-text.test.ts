import { describe, expect, it } from "vitest";
import { editDistance, graphemes } from "./plain-text.js";

describe("graphemes (#1452)", () => {
  it("counts a character made of several code points as one", () => {
    expect(graphemes("cafe\u0301.jpg")).toEqual(["c", "a", "f", "e\u0301", ".", "j", "p", "g"]);
    expect(graphemes("👩‍🍳.png")).toEqual(["👩‍🍳", ".", "p", "n", "g"]);
  });

  it("gives nothing for nothing, and joins back to the text", () => {
    expect(graphemes("")).toEqual([]);
    expect(graphemes("riverside terrace.jpg").join("")).toBe("riverside terrace.jpg");
  });
});

describe("editDistance (#1938)", () => {
  it("counts the letters to add, remove or change", () => {
    expect(editDistance("gallery", "gallery")).toBe(0);
    expect(editDistance("galery", "gallery")).toBe(1);
    expect(editDistance("gallary", "gallery")).toBe(1);
    expect(editDistance("gallerys", "gallery")).toBe(1);
    expect(editDistance("", "page")).toBe(4);
    expect(editDistance("page", "")).toBe(4);
    expect(editDistance("kitten", "sitting")).toBe(3);
  });

  it("counts two letters swapped as two changes by default, as the Classes field does", () => {
    expect(editDistance("pgae", "page")).toBe(2);
    expect(editDistance("form", "from")).toBe(2);
  });

  it("counts two letters swapped as one change with transpositions", () => {
    const swaps = { transpositions: true };
    expect(editDistance("pgae", "page", swaps)).toBe(1);
    expect(editDistance("imgae", "image", swaps)).toBe(1);
    expect(editDistance("form", "from", swaps)).toBe(1);
    // Optimal string alignment: a swapped pair is not edited again.
    expect(editDistance("ca", "abc", swaps)).toBe(3);
    // Plain changes count as they do without it.
    expect(editDistance("galery", "gallery", swaps)).toBe(1);
    expect(editDistance("kitten", "sitting", swaps)).toBe(3);
  });

  it("is the same both ways", () => {
    for (const [a, b] of [
      ["testimonals", "testimonials"],
      ["pgae", "page"],
      ["publsih", "publish"],
    ] as const) {
      expect(editDistance(a, b)).toBe(editDistance(b, a));
      expect(editDistance(a, b, { transpositions: true })).toBe(
        editDistance(b, a, { transpositions: true }),
      );
    }
  });
});
