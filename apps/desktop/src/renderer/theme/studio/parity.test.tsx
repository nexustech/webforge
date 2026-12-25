// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { THEME_SETTINGS } from "@webforge/themes";
import { afterEach, describe, expect, it } from "vitest";
import { fakeFonts } from "../../testing/fake-fonts.js";
import { sessionWith } from "../../testing/fixtures.js";
import { themePanelPropsForTest } from "../../testing/theme-fixtures.js";
import { ThemePanel } from "../ThemePanel.js";
import { themeTabSettingOf } from "../theme-tab-fields.js";
import { STUDIO_SETTINGS } from "./studio-settings.js";
import { createStudio, STUDIO_SECTIONS, type StudioState } from "./studio-state.js";
import { ThemeStudio } from "./ThemeStudio.js";

afterEach(cleanup);

/** The ids of the settings the Theme tab draws, with every group open. */
function drawnInTab(): Set<string> {
  const props = themePanelPropsForTest();
  props.state.setState({ closed: [] });
  const { container } = render(<ThemePanel {...props} session={sessionWith()} />);
  const ids = [...container.querySelectorAll("[data-field]")].flatMap(
    (row) => themeTabSettingOf(row.getAttribute("data-field") ?? "")?.id ?? [],
  );
  cleanup();
  return new Set(ids);
}

/** The ids of the settings Theme Studio draws with `state`. */
function drawnInStudio(state: Partial<StudioState>): string[] {
  const { siteWide, ownThemes } = themePanelPropsForTest();
  const studio = createStudio();
  studio.setState({ ...state, open: true });
  render(
    <ThemeStudio
      session={sessionWith()}
      studio={studio}
      siteWide={siteWide}
      ownThemes={ownThemes}
      itemPreviews={() => null}
      fonts={fakeFonts}
    />,
  );
  const ids = [...document.querySelectorAll("[data-setting]")].map(
    (row) => row.getAttribute("data-setting") ?? "",
  );
  cleanup();
  return ids;
}

const sorted = (ids: Iterable<string>) => [...ids].sort();

describe("the Theme tab and Theme Studio offer the same settings (5.60, TS-23)", () => {
  const every = sorted(THEME_SETTINGS.map(({ id }) => id));

  it("draws every setting of the theme in the Theme tab", () => {
    expect(sorted(drawnInTab())).toEqual(every);
  });

  it("draws every setting of the theme in Theme Studio, each in one place", () => {
    const drawn = [
      ...STUDIO_SECTIONS.filter((section) => section !== "components").map((section) => ({
        section,
      })),
      // The tokens that go with a kind's look: the buttons' and the cards'.
      { section: "components" as const, kind: "Button" },
      { section: "components" as const, kind: "Card" },
    ].flatMap(drawnInStudio);
    expect(sorted(drawn)).toEqual(every);
  });

  it("gives each setting its place in Theme Studio's data", () => {
    const placed = Object.values(STUDIO_SETTINGS).flatMap((settings) =>
      settings.map(({ id }) => id),
    );
    expect(sorted(placed)).toEqual(every);
  });
});
