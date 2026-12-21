import { render, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { toast } from "./components/ui/sonner.js";
import { StoryToaster, storyTheme } from "./stories.js";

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
  it.each(["light", "dark"] as const)(
    "draws the story's notices in its %s appearance",
    async (theme) => {
      const { container } = render(<StoryToaster globals={{ theme }} />);
      toast("Deleted Heading");
      const notice = await within(container).findByText("Deleted Heading");
      expect(notice.closest("[data-sonner-toaster]")?.getAttribute("data-sonner-theme")).toBe(
        theme,
      );
    },
  );
});
