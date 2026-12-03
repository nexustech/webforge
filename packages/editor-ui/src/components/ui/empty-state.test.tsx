// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LiveEmptyState } from "./empty-state.js";

afterEach(cleanup);

describe("LiveEmptyState (#1741)", () => {
  it("keeps its status there, empty, while there are results, and puts the empty state in it", () => {
    const { rerender } = render(<LiveEmptyState empty={false}>Nothing matches.</LiveEmptyState>);
    // There before the search finds nothing, so a screen reader hears the words when they come.
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("");

    rerender(<LiveEmptyState empty>Nothing matches.</LiveEmptyState>);

    expect(screen.getByRole("status")).toBe(status);
    expect(status.textContent).toBe("Nothing matches.");
  });
});
