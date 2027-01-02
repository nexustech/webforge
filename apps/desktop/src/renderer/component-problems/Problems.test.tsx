// @vitest-environment happy-dom
import { render, screen } from "@testing-library/react";
import type { ComponentProblem } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { Problem, problemText } from "./Problems.js";

describe("what an error said, under a problem", () => {
  it.each<[string, ComponentProblem]>([
    ["The code says: No rows", { code: "threw", details: "No rows", line: 2 }],
    // TypeScript's own words, not the code's (#2167).
    ["TypeScript says: No overload", { code: "type-other", details: "No overload", line: 2 }],
  ])("is marked as its own: %s", (said, problem) => {
    render(<Problem problem={problem} />);
    expect(screen.getByText(said)).toBeTruthy();
    expect(problemText(problem).split("\n").at(-1)).toBe(said);
  });
});
