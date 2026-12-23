// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { t } from "@webforge/i18n";
import { THEME_PRESETS } from "@webforge/themes";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeList } from "./ThemeList.js";

const ROW = 60;
/** The list shows four rows at a time. */
const AREA = 4 * ROW;
const topOf = (preset: string) => THEME_PRESETS.findIndex((each) => each.preset === preset) * ROW;

/** The list, with a button that sets Linen as a template does. */
function Lists({ initial }: { readonly initial: string }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <button type="button" onClick={() => setValue("linen")}>
        Template
      </button>
      <ThemeList name="theme" value={value} onChoose={setValue} />
    </>
  );
}

const area = () =>
  document.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]') ?? document.body;
const option = (name: string) => screen.getByRole<HTMLInputElement>("radio", { name });

describe("ThemeList (#2109)", () => {
  beforeEach(() => {
    // happy-dom lays nothing out: each row its place, by the theme it's for.
    vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return topOf(this.dataset.themeOption ?? "");
    });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(ROW);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(AREA);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("names each theme by its name alone, and describes it by what it's like", () => {
    render(<Lists initial="light" />);
    for (const { preset } of THEME_PRESETS) {
      const name = t(`theme.preset.${preset}` as "theme.preset.bistro");
      const about = document.getElementById(option(name).getAttribute("aria-describedby") ?? "");
      expect(about?.textContent, preset).toBe(
        t(`theme.preset.${preset}.about` as "theme.preset.bistro.about"),
      );
    }
  });

  it("shows the theme it opens with, and one a template sets", async () => {
    render(<Lists initial="gazette" />);
    expect(area().scrollTop).toBe(topOf("gazette") + ROW - AREA);

    await userEvent.click(screen.getByRole("button", { name: "Template" }));
    expect(option("Linen").checked).toBe(true);
    expect(area().scrollTop).toBe(topOf("linen") + ROW - AREA);
  });

  it("stays where it is when the person chooses", async () => {
    render(<Lists initial="light" />);
    expect(area().scrollTop).toBe(0);
    await userEvent.click(option("Linen"));
    expect(option("Linen").checked).toBe(true);
    expect(area().scrollTop).toBe(0);

    // And a template's choice after theirs still shows.
    await userEvent.click(option("Bistro"));
    await userEvent.click(screen.getByRole("button", { name: "Template" }));
    expect(area().scrollTop).toBe(topOf("linen") + ROW - AREA);
  });
});
