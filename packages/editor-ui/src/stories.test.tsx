import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { toast } from "./components/ui/sonner.js";
import { StoryToaster, storyTheme, wrapFaults } from "./stories.js";

describe("storyTheme", () => {
  it("is light when the theme toolbar says so", () => {
    expect(storyTheme({ theme: "light" })).toBe("light");
  });

  it("is dark otherwise, as the toolbar's default is", () => {
    expect(storyTheme({ theme: "dark" })).toBe("dark");
    expect(storyTheme({})).toBe("dark");
    expect(storyTheme({ theme: 1 })).toBe("dark");
  });
});

describe("StoryToaster", () => {
  // Each case's Toaster goes with it: one left mounted would draw the next case's notice too, and
  // React would still have work for it once the test's window is gone.
  afterEach(cleanup);

  it.each(["light", "dark"] as const)(
    "draws the story's notices in its %s appearance",
    async (theme) => {
      render(<StoryToaster globals={{ theme }} />);
      toast("Deleted Heading");
      const notice = await screen.findByText("Deleted Heading");
      expect(notice.closest("[data-sonner-toaster]")?.getAttribute("data-sonner-theme")).toBe(
        theme,
      );
    },
  );
});

describe("wrapFaults", () => {
  /** A line's box, from its left edge, top and width. */
  const line = (left: number, top: number, width = 100) => ({
    left,
    right: left + width,
    top,
    bottom: top + 17,
  });
  const holder = { left: 0, right: 300, top: 0, bottom: 200 };

  it("finds nothing wrong with lines that start at the first one's left edge", () => {
    expect(wrapFaults([line(10, 0), line(10, 17), line(10.4, 34)], holder)).toEqual([]);
  });

  it("counts a line's boxes side by side as one line", () => {
    expect(wrapFaults([line(10, 0), line(110, 0), line(10, 17)], holder)).toEqual([]);
  });

  it("finds a label on one line", () => {
    expect(wrapFaults([line(10, 0), line(110, 0)], holder)).toEqual([
      "it's on 1 line, not wrapped",
    ]);
  });

  it("finds a centred line", () => {
    expect(wrapFaults([line(10, 0, 200), line(60, 17)], holder)).toEqual([
      "line 2 starts at 60, not 10",
    ]);
  });

  it("finds a label past its holder's right edge", () => {
    expect(wrapFaults([line(10, 0, 400), line(10, 17)], holder)).toEqual([
      "it reaches 410, past its holder's 300",
    ]);
  });
});
