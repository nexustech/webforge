// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { atLevel, simpleModeCodesIn } from "@webforge/editor-ui/simple-mode";
import { t } from "@webforge/i18n";
import { DEFAULT_THEME, oneOffUsesIn, themeIdSchema } from "@webforge/model";
import { readableShade } from "@webforge/themes";
import { afterEach, describe, expect, it, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { themePreviewOf } from "../editor/theme-preview.js";
import { registriesForTest, sessionWith, siteWideForTest } from "../testing/fixtures.js";
import {
  ownThemesForTest,
  themePanelDepsForTest,
  themePanelPropsForTest,
} from "../testing/theme-fixtures.js";
import { registerThemePanel } from "./register-theme-panel.js";
import { createStudio } from "./studio/studio-state.js";
import { ThemePanel } from "./ThemePanel.js";

// Watched, not changed: which colours a shade is worked out for.
vi.mock("@webforge/themes", async (original) => {
  const actual = await original<typeof import("@webforge/themes")>();
  return { ...actual, readableShade: vi.fn(actual.readableShade) };
});

vi.mock("@webforge/model", async (original) => {
  const actual = await original<typeof import("@webforge/model")>();
  return { ...actual, oneOffUsesIn: vi.fn(actual.oneOffUsesIn) };
});

afterEach(cleanup);

/** A colour's picker (5.26): its swatch button, named by the colour. */
const colourPicker = (name: string) => screen.getByRole("button", { name });

/** The option groups' headings, each with whether it's open, as they're drawn. */
const groups = () =>
  Object.fromEntries(
    screen
      .getAllByRole("button")
      .filter((each) => each.closest("[data-field-group-heading]") !== null)
      .map((each) => [
        // Its name alone, without what a screen reader is told of its marks.
        [...each.childNodes].find((node) => node.nodeType === Node.TEXT_NODE)?.textContent,
        each.getAttribute("aria-expanded") === "true",
      ]),
  );

/** Opens, or folds, the option group `name` by its heading. */
const toggleGroup = (name: string) => userEvent.click(screen.getByRole("button", { name }));

const labels = (session: ReturnType<typeof sessionWith>) =>
  session.history.entries().map((entry) => entry.label);

describe("the Theme tab (2.3a)", () => {
  it("is added to the right column after Site, and removed again", () => {
    const { panels } = registriesForTest();
    const remove = registerThemePanel(panels, sessionWith(), themePanelDepsForTest());

    expect(panels.list()).toEqual([
      expect.objectContaining({ id: "theme", slot: "right.bottom", title: t("theme.panelTitle") }),
    ]);
    remove();
    expect(panels.list()).toEqual([]);
  });

  it("shows the theme as rows in groups: its preset, colours, fonts, sizes and tokens", async () => {
    render(<ThemePanel {...themePanelPropsForTest()} session={sessionWith()} />);

    expect(screen.getByRole("heading", { name: "Theme: Light" })).toBeTruthy();
    expect((screen.getByRole("combobox", { name: "Theme" }) as HTMLSelectElement).value).toBe(
      "light",
    );
    for (const colour of ["Brand", "Accent", "Second accent", "Surface", "Text"]) {
      expect(colourPicker(colour)).toBeTruthy();
    }
    expect(screen.getByRole("button", { name: "Headings Inter" })).toBeTruthy();
    // The accent font (3.22), beside the other two.
    expect(screen.getByRole("button", { name: "Accent Inter" })).toBeTruthy();
    expect(
      (screen.getByRole("combobox", { name: "Font pairing" }) as HTMLSelectElement).value,
    ).toBe("simple");
    await toggleGroup("Size of each kind of text");
    expect((screen.getByRole("combobox", { name: "Heading 1" }) as HTMLSelectElement).value).toBe(
      "5xl",
    );
    expect((screen.getByRole("combobox", { name: "Card style" }) as HTMLSelectElement).value).toBe(
      "flat",
    );
    await toggleGroup("Effects");
    expect(screen.getByRole("switch", { name: "Depth on buttons and fields" })).toBeTruthy();
  });

  it("keeps a preset it doesn't list as the theme's, by its name in the file", () => {
    const site = starterSite();
    // A name no preset has (2.13c added a Harbour), as a site from a newer Webforge may have.
    site.theme.preset = "from-a-newer-webforge";
    render(<ThemePanel {...themePanelPropsForTest()} session={sessionWith(site)} />);

    const preset = screen.getByRole("combobox", { name: "Theme" }) as HTMLSelectElement;
    expect(preset.value).toBe("from-a-newer-webforge");
    expect(screen.getByRole("heading", { name: "Theme: from-a-newer-webforge" })).toBeTruthy();
  });

  it("makes a token's change one labelled step", async () => {
    const session = sessionWith();
    render(<ThemePanel {...themePanelPropsForTest()} session={session} />);

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Card style" }), "raised");
    await toggleGroup("Size of each kind of text");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Heading 2" }), "4xl");

    const theme = session.history.document.getState().theme;
    expect(theme.cards.style).toBe("raised");
    expect(theme.typeScale.h2.size).toBe("4xl");
    expect(labels(session)).toEqual(["Changed card style", "Changed text size for Heading 2"]);
  });

  it("asks before switching the preset, and switches once confirmed (D7)", async () => {
    const session = sessionWith();
    const siteWide = siteWideForTest();
    render(<ThemePanel {...themePanelPropsForTest()} session={session} siteWide={siteWide} />);

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Theme" }), "atelier");

    expect(siteWide.asked).toHaveLength(1);
    await vi.waitFor(() => expect(labels(session)).toEqual(["Changed theme to “Atelier”"]));
    expect(await screen.findByRole("heading", { name: "Theme: Atelier" })).toBeTruthy();
  });

  it("says when a colour is hard to read with those it's used with, in words, with the ratio beside its code (WCAG AA, #1174)", async () => {
    const site = starterSite();
    // A pale brand colour: its own text, and the brand as text on the page, both fail.
    site.theme.colors.primary = { l: 0.85, c: 0.08, h: 277 };
    render(<ThemePanel {...themePanelPropsForTest()} session={sessionWith(site)} />);

    const row = (field: string) => {
      const found = document.querySelector<HTMLElement>(`[data-field="${field}"]`);
      if (found === null) throw new Error(`no ${field} row`);
      return found;
    };
    // As Site Check's row says it.
    expect(
      within(row("color.primary")).getByText("Text on Brand is hard to read on Brand"),
    ).toBeTruthy();
    expect(within(row("color.primary")).getByText("Brand is hard to read on Surface")).toBeTruthy();
    expect(row("color.secondary").textContent).not.toMatch(/hard to read/);

    await toggleGroup("Every colour");
    expect(
      within(row("everyColour.primary")).getByText(
        /^Brand is hard to read on Surface: [\d.]+:1, needs 4\.5:1$/,
      ),
    ).toBeTruthy();
  });

  it("offers a shade that reads beside a colour that doesn't, which takes the warnings away in one step (#1174)", async () => {
    const site = starterSite();
    site.theme.colors.primary = { l: 0.85, c: 0.08, h: 277 };
    const session = sessionWith(site);
    render(<ThemePanel {...themePanelPropsForTest()} session={session} />);

    await userEvent.click(screen.getByRole("button", { name: "Use a darker shade Brand" }));

    await vi.waitFor(() => expect(labels(session)).toEqual(["Changed brand colour"]));
    const brand = session.history.document.getState().theme.colors.primary;
    // Its own hue and chroma, as close as a screen shows them.
    expect(brand.c).toBeCloseTo(0.08, 2);
    expect(Math.abs(brand.h - 277)).toBeLessThan(1);
    expect(brand.l).toBeLessThan(0.85);
    expect(screen.queryByText(/hard to read/)).toBeNull();
    expect(screen.queryByRole("button", { name: /shade/ })).toBeNull();
  });

  it.each(["simple", "advanced"] as const)(
    "shows no codes as it opens in %s mode, and codes once a group with them is opened (TS-20)",
    async (level) => {
      const site = starterSite();
      // Hard to read, so its row has a warning.
      site.theme.colors.primary = { l: 0.85, c: 0.08, h: 277 };
      const { container } = render(
        <ThemePanel {...themePanelPropsForTest()} session={sessionWith(site)} />,
        { wrapper: atLevel(level) },
      );

      // Codes shown or said, but what every colour picker's swatch is described by in Advanced mode.
      const codes = () => simpleModeCodesIn(container).filter((each) => !swatchCodes.has(each));
      const swatchCodes = new Set(
        level === "simple"
          ? []
          : [...container.querySelectorAll('[data-slot="colour-picker-trigger"] .sr-only')].map(
              (each) => each.textContent ?? "",
            ),
      );
      // No code, ratio, px, file name or protocol (UI rules §8.3, #1738).
      expect(screen.getAllByText(/hard to read/).length).toBeGreaterThan(0);
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(codes()).toEqual([]);

      for (const group of ["Every colour", "Size of each kind of text"]) {
        await toggleGroup(group);
        expect(codes(), group).not.toEqual([]);
        await toggleGroup(group);
        expect(codes(), group).toEqual([]);
      }
    },
  );

  it("starts with the same groups folded in either mode, and none with Copy (TS-20)", () => {
    const drawn = (["simple", "advanced"] as const).map((level) => {
      render(<ThemePanel {...themePanelPropsForTest()} session={sessionWith()} />, {
        wrapper: atLevel(level),
      });
      const shown = groups();
      // Nothing to paste into here, so nothing to copy.
      expect(screen.queryByRole("button", { name: /^Copy / })).toBeNull();
      cleanup();
      return shown;
    });
    expect(drawn[0]).toEqual({
      Theme: true,
      Colours: true,
      "Colours from an image": false,
      "Your colours": false,
      "Every colour": false,
      "Reversed sections": false,
      Fonts: true,
      "Text sizes": true,
      "Size of each kind of text": false,
      "Weight and line height": false,
      Animations: true,
      Headings: true,
      Buttons: true,
      Links: false,
      Corners: true,
      Images: true,
      Cards: true,
      Sections: true,
      Spacing: true,
      Shadows: true,
      Borders: false,
      Effects: false,
    });
    expect(drawn[1]).toEqual(drawn[0]);
  });

  it("names each row once with every group open, and shows a colour's change in both its rows", async () => {
    const session = sessionWith();
    const { container } = render(<ThemePanel {...themePanelPropsForTest()} session={session} />);
    for (const heading of container.querySelectorAll('button[aria-expanded="false"]')) {
      fireEvent.click(heading);
    }
    expect(Object.values(groups())).not.toContain(false);

    for (const attribute of ["id", "data-field"]) {
      const all = [...container.querySelectorAll(`[${attribute}]`)].map((each) =>
        each.getAttribute(attribute),
      );
      expect(all.length).toBeGreaterThan(0);
      expect(all.filter((each, index) => all.indexOf(each) !== index)).toEqual([]);
    }

    const swatches = () =>
      ["color.primary", "everyColour.primary"].map((name) =>
        container
          .querySelector<HTMLElement>(`[data-field="${name}"] [data-swatch]`)
          ?.style.getPropertyValue("--swatch"),
      );
    const [before] = swatches();
    const hex = container.querySelector('[data-field="everyColour.primary"] input');
    if (hex === null) throw new Error("no code");
    fireEvent.change(hex, { target: { value: "#b45309" } });
    fireEvent.keyDown(hex, { key: "Enter" });
    fireEvent.blur(hex);
    await vi.waitFor(() => expect(labels(session)).toEqual(["Changed brand colour"]));
    const after = swatches();
    expect(after[0]).toBeTruthy();
    expect(after[0]).toBe(after[1]);
    expect(after[0]).not.toBe(before);
  });

  it("changes a colour only Every colour has, and one text style's size, a step each", async () => {
    const session = sessionWith();
    render(<ThemePanel {...themePanelPropsForTest()} session={session} />);
    await toggleGroup("Every colour");
    const hex = screen.getByRole("textbox", { name: "Neutral hex code" });
    await userEvent.clear(hex);
    await userEvent.type(hex, "#223344{Enter}");
    await vi.waitFor(() => expect(labels(session)).toEqual(["Changed Neutral colour"]));

    await toggleGroup("Size of each kind of text");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Small text" }), "base");
    expect(labels(session)).toEqual(["Changed Neutral colour", "Changed text size for Small text"]);
    // Sized one by one, so Text size, in either mode, says so.
    expect((screen.getByRole("combobox", { name: "Text size" }) as HTMLSelectElement).value).toBe(
      "own",
    );
  });

  it("changes a reversed colour, and a style's weight and line height, a step each (TS-23)", async () => {
    const session = sessionWith();
    render(<ThemePanel {...themePanelPropsForTest()} session={session} />);
    const before = session.history.document.getState().theme.colors.primary;
    await toggleGroup("Reversed sections");
    const hex = screen.getByRole("textbox", { name: "Brand hex code" });
    await userEvent.clear(hex);
    await userEvent.type(hex, "#223344{Enter}");
    await vi.waitFor(() =>
      expect(labels(session)).toEqual(["Changed Brand colour in reversed sections"]),
    );
    expect(session.history.document.getState().theme.colors.primary).toEqual(before);

    await toggleGroup("Weight and line height");
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Heading 1 weight" }),
      "Light",
    );
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Heading 1 line height" }),
      "Relaxed",
    );
    expect(session.history.document.getState().theme.typeScale.h1).toMatchObject({
      weight: 300,
      leading: "relaxed",
    });
    expect(labels(session).slice(1)).toEqual([
      "Changed text style for Heading 1",
      "Changed text style for Heading 1",
    ]);
  });

  it("adds a colour of the person's own, and finds those outside the theme, in Your colours (TS-23)", async () => {
    const site = starterSite();
    site.pages[site.homePageId]?.doc.content.push({
      type: "Section",
      props: { id: "one", lookBackground: "[#1f6feb]", content: [] },
    });
    const session = sessionWith(site);
    const walked = vi.mocked(oneOffUsesIn);
    walked.mockClear();
    render(<ThemePanel {...themePanelPropsForTest()} session={session} />);
    // The whole site is walked for them, so not while the group is folded.
    expect(walked).not.toHaveBeenCalled();

    await toggleGroup("Your colours");
    expect(screen.getByRole("heading", { name: "Colours outside your theme" })).toBeTruthy();
    // Its group's heading names Your colours already.
    expect(screen.queryByRole("heading", { name: "Your colours" })).toBeNull();
    expect(screen.getByText("Used once")).toBeTruthy();
    expect(walked).toHaveBeenCalledTimes(1);

    // Found, hidden and found again while a search is typed: the same site isn't walked again.
    const search = screen.getByRole("searchbox");
    await userEvent.type(search, "colours outside");
    expect(screen.getByRole("heading", { name: "Colours outside your theme" })).toBeTruthy();
    await userEvent.type(search, "x");
    expect(screen.queryByRole("heading", { name: "Colours outside your theme" })).toBeNull();
    await userEvent.clear(search);
    expect(screen.getByRole("heading", { name: "Colours outside your theme" })).toBeTruthy();
    expect(walked).toHaveBeenCalledTimes(1);

    // The page is beside the tab, so a use is selected on it at once.
    await userEvent.click(screen.getByRole("button", { name: /^Show Section on / }));
    expect(session.ui.getState().nodeId).toBe("one");

    await userEvent.click(screen.getByRole("button", { name: "Add a Colour" }));
    await vi.waitFor(() => expect(labels(session)).toEqual(["Added colour “Colour 1”"]));
    expect(screen.getByRole("textbox", { name: "Colour 1: its name" })).toBeTruthy();
    expect(walked).toHaveBeenCalledTimes(2);
  });

  it("offers colours from an image, in a group of its own (TS-23)", async () => {
    render(<ThemePanel {...themePanelPropsForTest()} session={sessionWith()} />);
    expect(screen.queryByRole("button", { name: "Colours from an Image…" })).toBeNull();
    await toggleGroup("Colours from an image");
    expect(screen.getByRole("button", { name: "Colours from an Image…" })).toBeTruthy();
  });

  it("finds a folded group's rows by the group's name, open while searched", async () => {
    render(<ThemePanel {...themePanelPropsForTest()} session={sessionWith()} />);
    await userEvent.type(screen.getByRole("searchbox"), "every col");
    expect(groups()).toEqual({ "Every colour": true });
    expect(screen.getByRole("textbox", { name: "Neutral hex code" })).toBeTruthy();
  });

  it("asks for a shade for the open rows only, while the groups are folded (#1174)", () => {
    const asked = vi.mocked(readableShade);
    asked.mockClear();
    render(<ThemePanel {...themePanelPropsForTest()} session={sessionWith()} />);
    expect(asked.mock.calls.map(([, role]) => role)).toEqual([
      "primary",
      "secondary",
      "accent",
      "base-100",
      "base-content",
    ]);
  });

  it("sets every style's size at once with Text size (LF-16)", async () => {
    const session = sessionWith();
    render(<ThemePanel {...themePanelPropsForTest()} session={session} />);
    const size = screen.getByRole("combobox", { name: "Text size" }) as HTMLSelectElement;
    expect([...size.options].map((option) => option.text)).toEqual([
      "Smaller",
      "Standard",
      "Larger",
    ]);
    expect(size.value).toBe("standard");

    await userEvent.selectOptions(size, "larger");

    const scale = session.history.document.getState().theme.typeScale;
    // Every style a size larger than the theme has it.
    expect([scale.h1.size, scale.h2.size, scale.body.size, scale.small.size]).toEqual([
      "6xl",
      "4xl",
      "xl",
      "base",
    ]);
    expect(labels(session)).toEqual(["Changed text size"]);
    // The first change saves the person's own copy of the built-in theme, renaming the tab's heading.
    expect((screen.getByRole("combobox", { name: "Text size" }) as HTMLSelectElement).value).toBe(
      "larger",
    );
  });

  it("says Your own for sizes set one by one, one style at a time (LF-16)", () => {
    const site = starterSite();
    site.theme.typeScale.h2.size = "4xl";
    render(<ThemePanel {...themePanelPropsForTest()} session={sessionWith(site)} />);

    const size = screen.getByRole("combobox", { name: "Text size" }) as HTMLSelectElement;
    expect(size.value).toBe("own");
    expect(size.selectedOptions[0]?.text).toBe("Your own");
  });

  it("changes a colour from its hex code at once, asking nothing (LF-15)", async () => {
    const session = sessionWith();
    const siteWide = siteWideForTest();
    render(<ThemePanel {...themePanelPropsForTest()} session={session} siteWide={siteWide} />);
    await toggleGroup("Every colour");

    const hex = screen.getByRole("textbox", { name: "Accent hex code" });
    await userEvent.clear(hex);
    await userEvent.type(hex, "#b45309{Enter}");

    await vi.waitFor(() => expect(labels(session)).toEqual(["Changed accent colour"]));
    expect(siteWide.asked).toEqual([]);
  });

  it("shows a colour while it's dragged, then makes it one step as the picker closes (5.30)", async () => {
    const session = sessionWith();
    const user = userEvent.setup({ delay: null });
    render(<ThemePanel {...themePanelPropsForTest()} session={session} />);
    const previews = themePreviewOf(session);
    const before = session.history.document.getState().theme.colors.primary;

    await user.click(colourPicker("Brand"));
    screen.getByRole("slider", { name: "Hue" }).focus();
    await user.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}");
    // Shown at the next frame, not changed: the theme as it would be, and no step yet.
    await vi.waitFor(() => expect(previews.getState().preview).toBeDefined());
    const shown = previews.getState().preview;
    expect(shown?.chosen).toBe(false);
    expect(shown?.theme.colors.primary).not.toEqual(before);
    expect(session.history.document.getState().theme.colors.primary).toEqual(before);
    expect(labels(session)).toEqual([]);

    await user.click(colourPicker("Brand"));
    await vi.waitFor(() => expect(labels(session)).toEqual(["Changed brand colour"]));
    expect(session.history.document.getState().theme.colors.primary).toEqual(
      shown?.theme.colors.primary,
    );
    expect(previews.getState().preview?.chosen).toBe(true);
  });

  it("leaves the theme as it was when the picker is closed with Escape, with no step (5.30)", async () => {
    const session = sessionWith();
    const user = userEvent.setup({ delay: null });
    render(<ThemePanel {...themePanelPropsForTest()} session={session} />);
    const before = session.history.document.getState();

    await user.click(colourPicker("Accent"));
    screen.getByRole("slider", { name: "Hue" }).focus();
    await user.keyboard("{End}");
    await vi.waitFor(() => expect(themePreviewOf(session).getState().preview).toBeDefined());
    await user.keyboard("{Escape}");

    expect(themePreviewOf(session).getState().preview).toBeUndefined();
    expect(session.history.document.getState()).toBe(before);
    expect(labels(session)).toEqual([]);
  });
});

describe("the Theme tab's own themes (2.23, PH2-17)", () => {
  it("lists the person's own themes first, and saves one without asking at a built-in one's first change (LF-15)", async () => {
    const session = sessionWith();
    const night = {
      ...structuredClone(DEFAULT_THEME),
      own: { id: themeIdSchema.parse("theme0000000000n"), name: "Night" },
    };
    const ownThemes = ownThemesForTest([night]);
    const askName = vi.spyOn(ownThemes, "askName");
    render(<ThemePanel {...themePanelPropsForTest()} session={session} ownThemes={ownThemes} />);

    const preset = screen.getByRole("combobox", { name: "Theme" }) as HTMLSelectElement;
    await vi.waitFor(() => expect(preset.options[0]?.textContent).toBe("Night"));
    expect(preset.options[1]?.textContent).toBe("Light");

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Card style" }), "raised");
    await vi.waitFor(() => expect(labels(session)).toEqual(["Changed card style"]));
    expect(askName).not.toHaveBeenCalled();
    expect(session.history.document.getState().theme.own?.name).toBe("Light (yours)");
    expect(screen.getByRole("heading", { name: /Light \(yours\)/ })).toBeDefined();
  });

  it("keeps its fields, their scroll and the focus when the first change renames it (#2434)", async () => {
    const session = sessionWith();
    render(<ThemePanel {...themePanelPropsForTest()} session={session} />);
    const card = screen.getByRole("combobox", { name: "Card style" });
    const fields = card.closest<HTMLElement>("[role=tabpanel]");
    if (fields === null) throw new Error("no fields");
    fields.scrollTop = 300;
    card.focus();

    await userEvent.selectOptions(card, "raised");
    await vi.waitFor(() =>
      expect(session.history.document.getState().theme.own?.name).toBe("Light (yours)"),
    );

    // The same controls, not new ones: the heading changed, but the theme is still the theme.
    expect(screen.getByRole("combobox", { name: "Card style" })).toBe(card);
    expect(card.closest("[role=tabpanel]")).toBe(fields);
    expect(fields.isConnected).toBe(true);
    expect(fields.scrollTop).toBe(300);
    expect(document.activeElement).toBe(card);
  });
});

describe("the Theme tab's reveal (3.12, CT-3)", () => {
  it("scrolls to the field a request names and focuses it, once drawn", () => {
    const { panels } = registriesForTest();
    const remove = registerThemePanel(panels, sessionWith(), themePanelDepsForTest());
    const Theme = panels.list()[0]?.component;
    if (Theme === undefined) throw new Error("not registered");
    // Asked for before the tab is drawn, as the Edit panel's provenance does.
    panels.show("theme", "token.shadow");
    render(<Theme />);

    const row = document.querySelector('[data-field="token.shadow"]');
    expect(row?.contains(document.activeElement)).toBe(true);
    remove();
  });

  it("opens a folded group to show the field a request names, in either mode (TS-20)", () => {
    for (const level of ["simple", "advanced"] as const) {
      const { panels } = registriesForTest();
      const remove = registerThemePanel(panels, sessionWith(), themePanelDepsForTest());
      const Theme = panels.list()[0]?.component;
      if (Theme === undefined) throw new Error("not registered");
      // As the Edit panel's "Theme's: Heading 2" asks (provenance).
      panels.show("theme", "textSize.h2");
      render(<Theme />, { wrapper: atLevel(level) });
      const row = document.querySelector('[data-field="textSize.h2"]');
      expect(row?.contains(document.activeElement)).toBe(true);
      // Its group alone: the others stay as they were.
      expect(groups()).toMatchObject({ "Size of each kind of text": true, "Every colour": false });
      cleanup();
      remove();
    }
  });

  it("keeps a group as it was left while another tab is shown, through a change of mode", async () => {
    const { panels } = registriesForTest();
    const remove = registerThemePanel(panels, sessionWith(), themePanelDepsForTest());
    const Theme = panels.list()[0]?.component;
    if (Theme === undefined) throw new Error("not registered");
    const { unmount } = render(<Theme />, { wrapper: atLevel("simple") });
    await toggleGroup("Every colour");
    await toggleGroup("Buttons");
    // Another tab shown: this one isn't drawn.
    unmount();
    render(<Theme />, { wrapper: atLevel("advanced") });
    expect(groups()).toMatchObject({ "Every colour": true, Buttons: false, Links: false });
    remove();
  });

  it("opens Theme Studio's Sections and elements at a kind's look", () => {
    const { panels } = registriesForTest();
    const studio = createStudio();
    const remove = registerThemePanel(panels, sessionWith(), {
      ...themePanelDepsForTest(),
      studio,
    });

    panels.show("theme", "look:Button");

    expect(studio.getState()).toMatchObject({
      open: true,
      section: "components",
      kind: "Button",
    });
    // Nothing waits (M1): another kind shows at once.
    panels.show("theme", "look:Hero");
    expect(studio.getState()).toMatchObject({ open: true, section: "components", kind: "Hero" });
    remove();
    // Removed, it no longer listens.
    studio.setState({ open: false });
    panels.show("theme", "look:Hero");
    expect(studio.getState().open).toBe(false);
  });
});
