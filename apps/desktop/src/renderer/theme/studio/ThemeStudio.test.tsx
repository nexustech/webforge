// @vitest-environment happy-dom

import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { atLevel } from "@webforge/editor-ui/simple-mode";
import { focusByKey } from "@webforge/editor-ui/testing";
import { t } from "@webforge/i18n";
import {
  DEFAULT_THEME,
  type SharedSectionId,
  THEME_NAME_MAX,
  type Theme,
  themeIdSchema,
} from "@webforge/model";
import { describedText } from "@webforge/test-utils";
import { contrastIssues, textScaleOf } from "@webforge/themes";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OwnTheme, ThemesApi } from "../../../shared/ipc/themes.js";
import { starterSite } from "../../../shared/starter-site.js";
import { undoReachesSite } from "../../editor/dialog-keys.js";
import { type Announcement, runHistoryCommand } from "../../editor/editor-session.js";
import { createOwnThemes } from "../../editor/own-themes.js";
import { sessionWith, siteWideForTest } from "../../testing/fixtures.js";
import {
  ownThemesForTest,
  paleBrand,
  themePanelPropsForTest,
  themeStudioPropsForTest,
} from "../../testing/theme-fixtures.js";
import { OwnThemeDialogs } from "../OwnThemeDialogs.js";
import { ThemePanel } from "../ThemePanel.js";
import { createStudio, type StudioSection } from "./studio-state.js";
import { ThemeStudio, type ThemeStudioProps } from "./ThemeStudio.js";

afterEach(cleanup);

/** Theme Studio open on `section`, on `site`, the starter one by default, with a confirmation that says yes. */
function setUp(section: StudioSection = "themes", site = starterSite()) {
  const session = sessionWith(site);
  const studio = createStudio();
  studio.setState({ open: true, section });
  const siteWide = siteWideForTest();
  render(
    <ThemeStudio
      {...themeStudioPropsForTest()}
      session={session}
      studio={studio}
      siteWide={siteWide}
    />,
  );
  return {
    session,
    studio,
    siteWide,
    dialog: () => within(screen.getByRole("dialog", { name: "Theme Studio" })),
    labels: () => session.history.entries().map((entry) => entry.label),
    theme: () => session.history.document.getState().theme,
    user: userEvent.setup({ delay: null }),
  };
}

describe("Theme Studio (2.3b, F-DS-7)", () => {
  it("opens from the Theme tab's button, as a large dialog in the window, and closes again", async () => {
    const session = sessionWith();
    const studio = createStudio();
    render(
      <>
        <ThemePanel {...themePanelPropsForTest()} session={session} studio={studio} />
        <ThemeStudio {...themeStudioPropsForTest()} session={session} studio={studio} />
      </>,
    );

    await userEvent.click(screen.getByRole("button", { name: "Open Theme Studio" }));
    const dialog = screen.getByRole("dialog", { name: "Theme Studio" });
    // It edits the site as it goes, so Undo in it is the site's (#3262).
    expect(undoReachesSite(document)).toBe(true);
    expect(
      within(dialog)
        .getAllByRole("tab")
        .map((tab) => tab.textContent),
    ).toEqual(["Themes", "Colours", "Text", "Styles", "Sections and elements"]);
    await userEvent.keyboard("{Escape}");
    expect(studio.getState().open).toBe(false);
  });

  it("opens with the focus on its section's tab, keeping the section it opens on (CT-11)", async () => {
    const { studio } = setUp("components");

    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("tab", { name: "Sections and elements" }),
      ),
    );
    expect(studio.getState().section).toBe("components");
  });

  it("keeps a sample page in the theme in view over Colours, Text and Styles, not Themes (CT-11)", async () => {
    const session = sessionWith();
    const studio = createStudio();
    studio.setState({ open: true, section: "themes" });
    render(
      <ThemeStudio
        {...themeStudioPropsForTest()}
        session={session}
        studio={studio}
        itemPreviews={(node, device, theme) => (
          <span data-testid={`${node.type}-${device}`}>
            {JSON.stringify(theme?.colors.primary)}
          </span>
        )}
      />,
    );
    const user = userEvent.setup({ delay: null });
    const page = () => screen.queryByRole("region", { name: "A sample page in your theme" });
    expect(page()).toBeNull();

    for (const section of ["Colours", "Text", "Styles"]) {
      await user.click(screen.getByRole("tab", { name: section }));
      const shown = within(page() as HTMLElement);
      expect(shown.getByTestId("Hero-desktop")).toBeDefined();
      expect(shown.getByTestId("Features-mobile")).toBeDefined();
      expect(shown.getByTestId("CallToAction-desktop").textContent).toBe(
        JSON.stringify(session.history.document.getState().theme.colors.primary),
      );
    }
    // Drawn in the theme as it changes.
    await user.click(screen.getByRole("tab", { name: "Colours" }));
    const hex = screen.getByRole("textbox", { name: "Brand Page hex code" });
    await user.clear(hex);
    await user.type(hex, "#0369a1{Enter}");
    await vi.waitFor(() =>
      expect(within(page() as HTMLElement).getByTestId("Hero-desktop").textContent).toBe(
        JSON.stringify(session.history.document.getState().theme.colors.primary),
      ),
    );
    expect(session.history.document.getState().theme.colors.primary).not.toEqual(
      starterSite().theme.colors.primary,
    );
  });

  it("shows each theme as a card, its own marked, and switches to one once asked (D7)", async () => {
    const { dialog, siteWide, labels, theme, user } = setUp();

    const light = dialog().getByRole("button", { name: /Light/ });
    expect(light.getAttribute("aria-pressed")).toBe("true");
    await user.click(dialog().getByRole("button", { name: /Bistro/ }));

    expect(siteWide.asked).toHaveLength(1);
    await vi.waitFor(() => expect(theme().preset).toBe("bistro"));
    expect(labels()).toEqual(["Changed theme to “Bistro”"]);
  });

  it("sets a reversed section's colour on its own, with shades and warnings per palette", async () => {
    const { dialog, labels, theme, user } = setUp("colors");
    const page = theme().colors.info;

    expect(dialog().getAllByRole("list", { name: "Shades of Brand" })).toHaveLength(2);
    const hex = dialog().getByRole("textbox", { name: "Information Reversed sections hex code" });
    await user.clear(hex);
    await user.type(hex, "#0369a1{Enter}");

    await vi.waitFor(() =>
      expect(labels()).toEqual(["Changed Information colour in reversed sections"]),
    );
    expect(theme().colors.info).toEqual(page);
  });

  it("says a colour is hard to read with the ratio, in either mode (TS-20)", () => {
    const site = starterSite();
    // The text the colour of the page: hard to read, in either palette.
    site.theme.colors["base-content"] = site.theme.colors["base-100"];
    for (const level of ["simple", "advanced"] as const) {
      const studio = createStudio();
      studio.setState({ open: true, section: "colors" });
      render(
        <ThemeStudio {...themeStudioPropsForTest()} session={sessionWith(site)} studio={studio} />,
        { wrapper: atLevel(level) },
      );
      const texts = screen.getAllByText(/ is hard to read on /).map((each) => each.textContent);
      expect(texts.length).toBeGreaterThan(0);
      expect(texts.filter((each) => !/\d:1/.test(each ?? ""))).toEqual([]);
      cleanup();
    }
  });

  it("sets a text style's size, weight and line height, and the links' underline", async () => {
    const { dialog, labels, theme, user } = setUp("text");

    await user.selectOptions(dialog().getByRole("combobox", { name: "Heading 1 Weight" }), "800");
    await user.selectOptions(
      dialog().getByRole("combobox", { name: "Body text Line height" }),
      "normal",
    );
    await user.selectOptions(dialog().getByRole("combobox", { name: "Underline links" }), "hover");

    expect(theme().typeScale.h1.weight).toBe(800);
    expect(theme().typeScale.body.leading).toBe("normal");
    expect(theme().links.underline).toBe("hover");
    expect(labels()).toEqual([
      "Changed text style for Heading 1",
      "Changed text style for Body text",
      "Changed link style",
    ]);
  });

  it("sets the fonts and the size of all the text, one step each (5.60)", async () => {
    const { dialog, labels, theme, user } = setUp("text");

    await user.selectOptions(dialog().getByRole("combobox", { name: "Font pairing" }), "classic");
    const paired = theme().fonts;
    await user.click(dialog().getByRole("button", { name: /^Body text / }));
    const picker = within(screen.getByRole("dialog", { name: "Choose a Font" }));
    await user.type(picker.getByRole("searchbox"), "Inter");
    await user.keyboard("{Enter}");
    await user.selectOptions(dialog().getByRole("combobox", { name: "Text size" }), "larger");

    expect(theme().fonts.heading).toEqual(paired.heading);
    expect(theme().fonts.body.family).toBe("Inter");
    expect(textScaleOf(theme())).toBe("larger");
    expect(labels()).toHaveLength(3);
  });

  it("offers a shade that reads under a colour that's hard to read, there and in one step (5.60)", async () => {
    const { dialog, labels, theme, user } = setUp("colors", paleBrand());

    await user.click(dialog().getByRole("button", { name: "Use a darker shade Brand Page" }));

    expect(theme().colors.primary.l).toBeLessThan(0.7);
    expect(contrastIssues(theme()).filter((each) => each.palette === "colors")).toEqual([]);
    expect(labels().at(-1)).toBe("Changed brand colour");
  });

  it("sets the other styles, the corner scale drawn as samples", async () => {
    const { dialog, labels, theme, user } = setUp("styles");

    const corners = dialog().getByRole("radiogroup", { name: "Corners of boxes and cards" });
    await user.click(within(corners).getByRole("radio", { name: "Extra large" }));
    await user.click(dialog().getByRole("checkbox", { name: "Grain on surfaces" }));

    expect(theme().radius.box).toBe("xl");
    expect(theme().effects.noise).toBe(true);
    expect(labels()).toEqual(["Changed corner style", "Changed effects"]);
    // The buttons' tokens and the card style are in Sections and elements, with their looks (3.12).
    expect(dialog().queryByRole("combobox", { name: "Card style" })).toBeNull();
  });

  it("sets the site's Animations, first in Styles, with its help line as the Theme tab has it (5.46)", async () => {
    const { dialog, labels, theme, user } = setUp("styles");

    const animations = dialog().getByRole("combobox", { name: "Animations" });
    expect(dialog().getAllByRole("combobox")[0]).toBe(animations);
    expect(describedText(animations)).toBe(t("theme.token.animations.help"));
    await user.selectOptions(animations, "subtle");

    expect(theme().animations).toBe("subtle");
    expect(labels()).toEqual(["Changed animations"]);
    // A row with no help line has no description.
    expect(describedText(dialog().getByRole("combobox", { name: "Image corners" }))).toBe("");
  });
});

describe("Theme Studio's My themes (2.23, PH2-17)", () => {
  /**
   * Theme Studio on its themes, with My themes holding a "Night" theme, and its dialogs; the site
   * on Night from the start when `siteOnNight`.
   */
  async function withMyThemes(nightName = "Night", siteOnNight = false) {
    const night: OwnTheme = {
      ...structuredClone(DEFAULT_THEME),
      scheme: "dark",
      own: { id: themeIdSchema.parse("theme0000000000n"), name: nightName },
    };
    const session = siteOnNight
      ? sessionWith({ ...starterSite(), theme: structuredClone(night) })
      : sessionWith();
    const studio = createStudio();
    studio.setState({ open: true, section: "themes" });
    const api = {
      list: vi.fn(() => Promise.resolve({ themes: [night], damaged: false })),
      keep: vi.fn(() => Promise.resolve("kept" as const)),
      remove: vi.fn(() => Promise.resolve(null)),
    } satisfies ThemesApi;
    const ownThemes = createOwnThemes(() => api, { notify: () => undefined });
    function Window() {
      return (
        <>
          <ThemeStudio
            {...themeStudioPropsForTest()}
            session={session}
            studio={studio}
            ownThemes={ownThemes}
          />
          <OwnThemeDialogs ownThemes={ownThemes} site={session.history.document.getState().theme} />
        </>
      );
    }
    render(<Window />);
    const dialog = () => within(screen.getByRole("dialog", { name: "Theme Studio" }));
    await dialog().findByRole("button", { name: /^Night/ });
    return {
      session,
      api,
      dialog,
      labels: () => session.history.entries().map((entry) => entry.label),
      theme: () => session.history.document.getState().theme,
      user: userEvent.setup({ delay: null }),
    };
  }

  it("lists the person's own themes first, then the built-in ones, and uses one", async () => {
    const { dialog, labels, theme, user } = await withMyThemes();

    const mine = dialog().getByRole("list", { name: "My themes" });
    expect(within(mine).getAllByRole("button", { name: /^Night/ })).toHaveLength(1);
    expect(dialog().getByRole("list", { name: "Built-in themes" })).toBeDefined();
    await user.click(within(mine).getByRole("button", { name: /^Night/ }));

    await vi.waitFor(() => expect(theme().own?.name).toBe("Night"));
    expect(labels()).toEqual(["Changed theme to “Night”"]);
  });

  it("says the person's own couldn't be read, not that they have none (#3162)", async () => {
    const studio = createStudio();
    studio.setState({ open: true, section: "themes" });
    const ownThemes = ownThemesForTest([], { unread: true });
    render(
      <ThemeStudio
        {...themeStudioPropsForTest()}
        session={sessionWith()}
        studio={studio}
        ownThemes={ownThemes}
      />,
    );
    const said = await screen.findByRole("alert");
    expect(said.textContent).toBe(t("theme.own.unread"));
    expect(screen.queryByText(t("theme.own.none"))).toBeNull();
    expect(screen.getByRole("button", { name: t("app.readAgain") })).toBeTruthy();
  });

  it("says the list kept before is damaged, not that they have none, also beside the site's own (#3165)", async () => {
    const said = async (session: ReturnType<typeof sessionWith>) => {
      const studio = createStudio();
      studio.setState({ open: true, section: "themes" });
      const view = render(
        <ThemeStudio
          {...themeStudioPropsForTest()}
          session={session}
          studio={studio}
          ownThemes={ownThemesForTest([], { damaged: true })}
        />,
      );
      expect((await screen.findByRole("alert")).textContent).toBe(t("theme.own.damaged"));
      expect(screen.queryByText(t("theme.own.none"))).toBeNull();
      expect(screen.queryByRole("button", { name: t("app.readAgain") })).toBeNull();
      return view;
    };
    (await said(sessionWith())).unmount();

    const own = { id: themeIdSchema.parse("theme0000000000n"), name: "Night" };
    await said(
      sessionWith({ ...starterSite(), theme: { ...structuredClone(DEFAULT_THEME), own } }),
    );
    const mine = screen.getByRole("list", { name: "My themes" });
    expect(within(mine).getAllByRole("button", { name: /^Night/ })).toHaveLength(1);
  });

  it("creates a new theme from a built-in one, by name", async () => {
    const { dialog, labels, theme, user } = await withMyThemes();

    await user.click(dialog().getByRole("button", { name: "New Theme…" }));
    const form = within(await screen.findByRole("dialog", { name: "New Theme" }));
    await user.selectOptions(form.getByRole("combobox", { name: "Start from" }), "bistro");
    const name = form.getByRole("textbox", { name: "Theme name" });
    await user.clear(name);
    await user.type(name, "Shop");
    await user.click(form.getByRole("button", { name: "Create Theme" }));

    await vi.waitFor(() => expect(theme().own?.name).toBe("Shop"));
    expect(theme().preset).toBe("bistro");
    expect(labels()).toEqual(["Created theme “Shop”"]);
  });

  it("holds Create Theme while the name it starts with is too long, saying so (#2231)", async () => {
    // The site's theme as long as a theme's name may be: its copy's name, "… copy", is longer.
    const { dialog, theme, user } = await withMyThemes(
      `Night ${"x".repeat(THEME_NAME_MAX - 6)}`,
      true,
    );
    expect(theme().own?.name).toHaveLength(THEME_NAME_MAX);

    await user.click(dialog().getByRole("button", { name: "New Theme…" }));
    const form = within(await screen.findByRole("dialog", { name: "New Theme" }));
    const create = form.getByRole("button", { name: "Create Theme" });
    expect(create.getAttribute("aria-disabled")).toBe("true");
    expect(describedText(create)).toBe(
      `“Theme name” is too long: shorten it to ${THEME_NAME_MAX} characters or fewer.`,
    );
  });

  it("renames and deletes one of the person's own; the site keeps its copy", async () => {
    const { dialog, api, labels, theme, user } = await withMyThemes();
    await user.click(dialog().getByRole("button", { name: /^Night/ }));
    await vi.waitFor(() => expect(theme().own?.name).toBe("Night"));

    await user.click(dialog().getByRole("button", { name: "Rename “Night”…" }));
    const rename = within(await screen.findByRole("dialog", { name: "Rename Theme" }));
    const name = rename.getByRole("textbox", { name: "Theme name" });
    await user.clear(name);
    await user.type(name, "Late night");
    await user.click(rename.getByRole("button", { name: "Rename" }));
    await vi.waitFor(() => expect(theme().own?.name).toBe("Late night"));
    expect(labels()).toEqual(["Changed theme to “Night”", "Renamed theme to “Late night”"]);

    await user.click(dialog().getByRole("button", { name: "Delete “Late night”…" }));
    const remove = within(await screen.findByRole("alertdialog"));
    expect(remove.getByText(/This site keeps its copy/)).toBeDefined();
    await user.click(remove.getByRole("button", { name: "Delete Theme" }));

    expect(api.remove).toHaveBeenCalledWith("theme0000000000n");
    expect(theme().own?.name).toBe("Late night");
    expect(labels()).toHaveLength(2);
  });
});

describe("Theme Studio's Sections and elements (3.12, CT-1; M1)", () => {
  /**
   * Theme Studio on Sections and elements' Button, on a site with two Buttons, with a preview strip that says
   * which look it draws, and the notices it shows. A change waits for `saving`, if given, as it does
   * while Version History saves a version.
   */
  function onButton(saving?: Promise<void>) {
    const site = starterSite();
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    home.doc.content.push({
      type: "Section",
      props: {
        id: "buttons",
        content: [
          { type: "Button", props: { id: "b1", label: "Book" } },
          { type: "Button", props: { id: "b2", label: "Call" } },
        ],
      },
    });
    const session = sessionWith(site);
    const studio = createStudio();
    studio.setState({ open: true, section: "components", kind: "Button" });
    const siteWide = siteWideForTest();
    if (saving !== undefined) siteWide.beforeUnaskedChange = () => saving;
    const notices: Announcement[] = [];
    session.onEntryAdded((_entry, _kind, announced) => {
      if (announced !== false) notices.push(announced);
    });
    const lookOf = (type: string, theme?: Theme) =>
      JSON.stringify((theme ?? session.history.document.getState().theme).looks?.[type] ?? {});
    render(
      <ThemeStudio
        {...themeStudioPropsForTest()}
        session={session}
        studio={studio}
        siteWide={siteWide}
        itemPreviews={(node, device, theme) => (
          <span data-testid={`preview-${device}`}>{lookOf(node.type, theme)}</span>
        )}
      />,
    );
    return {
      session,
      studio,
      siteWide,
      notices,
      dialog: () => within(screen.getByRole("dialog", { name: "Theme Studio" })),
      button: () => within(screen.getByRole("region", { name: "Button" })),
      kinds: () => screen.getByRole("combobox", { name: "Section or element to style" }),
      labels: () => session.history.entries().map((entry) => entry.label),
      theme: () => session.history.document.getState().theme,
      user: userEvent.setup({ delay: null }),
    };
  }

  it("measures a kind's text on what its preview draws it on, as Site Check does (#2935, #2945)", () => {
    const warnings = (type: string, look: Readonly<Record<string, unknown>>) => {
      const site = starterSite();
      site.theme = { ...site.theme, looks: { [type]: look } };
      const studio = createStudio();
      studio.setState({ open: true, section: "components", kind: type });
      render(
        <ThemeStudio {...themeStudioPropsForTest()} session={sessionWith(site)} studio={studio} />,
      );
      const said = screen.queryAllByText(/^Hard to/).length;
      cleanup();
      return said;
    };
    // On the Call to action's dark banner: the band's own colour can't be read, a pale one can.
    expect(warnings("CallToAction", { lookTitleColor: "neutral" })).toBe(1);
    expect(warnings("CallToAction", { lookTitleColor: "neutral-content" })).toBe(0);
    // On the look's own background, and never for a colour that's no text's.
    expect(warnings("TextSection", { lookTitleColor: "neutral-content" })).toBe(1);
    expect(
      warnings("TextSection", { lookTitleColor: "neutral-content", lookBackground: "neutral" }),
    ).toBe(0);
    expect(warnings("TextSection", { lookBorder: "thin", lookBorderColor: "base-300" })).toBe(0);
  });

  it("names the tab in the glossary's words, never Components, and its kind list apart (UR-8, #1748)", () => {
    const { dialog, kinds } = onButton();

    expect(dialog().getByRole("tab", { name: "Sections and elements" })).toBeTruthy();
    expect(dialog().queryByText(/\bComponents\b/)).toBeNull();
    expect(dialog().queryAllByRole("tab", { name: /Components/ })).toEqual([]);
    // Two controls, two names: a screen reader tells the tab and the list beside it apart.
    expect(kinds().getAttribute("aria-label")).toBe("Section or element to style");
  });

  it("applies each change at once as one step, unasked, saying how many it restyled with Undo", async () => {
    const { dialog, button, kinds, labels, theme, siteWide, notices, user } = onButton();
    // In the bar at the top, by category (CT-11).
    expect(kinds().querySelector('optgroup[label="Sections"] option[value="Card"]')).not.toBeNull();
    expect((kinds() as HTMLSelectElement).value).toBe("Button");
    // The theme's button tokens beside the Button look, as in the Theme tab.
    expect(button().getByText("Every button")).toBeDefined();
    // No draft's bar, and nothing to compare: what shows is the theme.
    expect(dialog().queryByRole("button", { name: "Apply Changes" })).toBeNull();
    expect(dialog().queryByRole("radio", { name: "Theme now" })).toBeNull();
    // The reset is in the bar, always there (#1517): unavailable while nothing is set, saying
    // what it does, then why it's off (#2023).
    const reset = () => dialog().getByRole("button", { name: "Reset Button to Default" });
    expect(reset().getAttribute("aria-disabled")).toBe("true");
    expect(describedText(reset())).toBe(
      `${t("theme.components.resetHelp", { item: "Button" })} ${t("theme.components.none", { item: "Button" })}`,
    );
    expect(kinds().querySelector('option[value="Button"]')?.textContent).toBe("Button");

    await user.selectOptions(button().getByRole("combobox", { name: "Corners" }), "full");
    await waitFor(() => expect(labels()).toEqual(["Changed the theme's look for Button"]));
    await user.selectOptions(button().getByRole("combobox", { name: "Shadow" }), "large");
    await waitFor(() =>
      expect(labels()).toEqual([
        "Changed the theme's look for Button",
        "Changed the theme's look for Button",
      ]),
    );
    expect(theme().looks).toEqual({ Button: { lookCorners: "full", lookShadow: "large" } });
    expect(screen.getByTestId("preview-desktop").textContent).toBe(
      JSON.stringify({ lookCorners: "full", lookShadow: "large" }),
    );
    // Never asked (M1, amending D7): said after, one notice for the kind, replaced as it goes.
    expect(siteWide.asked).toEqual([]);
    const said = { message: "Changed every Button on your site (2)", id: "theme-look:Button" };
    expect(notices).toEqual([said, said]);

    // What's changed is marked (#1517): the kind in the list, in words, and each field set in
    // the look, with the Edit panel's words for where its value comes from.
    expect(kinds().querySelector('option[value="Button"]')?.textContent).toBe("Button (changed)");
    const corners = button().getByRole("combobox", { name: "Corners" });
    expect(corners.closest("[data-field]")?.querySelector("[data-changed-dot]")).not.toBeNull();
    expect(corners.closest("[data-field]")?.textContent).toContain("Set here");
    expect(reset().getAttribute("aria-disabled")).toBe("false");
    // Available, its tooltip says what it does alone.
    await act(async () => {
      focusByKey(reset());
    });
    expect((await screen.findByRole("tooltip")).textContent).toBe(
      t("theme.components.resetHelp", { item: "Button" }),
    );
    const tokens = theme().buttons;

    // Reset is a step of its own at once: back to the theme's defaults, the look alone.
    await user.click(reset());
    await waitFor(() => expect(theme().looks).toBeUndefined());
    expect(labels().at(-1)).toBe("Reset the theme's look for Button");
    expect(theme().buttons).toEqual(tokens);
    expect(kinds().querySelector('option[value="Button"]')?.textContent).toBe("Button");
    expect(reset().getAttribute("aria-disabled")).toBe("true");
  });

  it("previews the run of changes in the field in use, and writes it as the field is left", async () => {
    const { studio, labels, theme } = onButton();
    // A slider held, or keys pressed within a pause: the run is drawn, not written yet.
    act(() =>
      studio.setState({
        draft: { type: "Button", item: "Button", change: { lookShadow: "large" } },
      }),
    );
    expect(screen.getByTestId("preview-desktop").textContent).toBe(
      JSON.stringify({ lookShadow: "large" }),
    );
    expect(theme().looks).toBeUndefined();
    expect(labels()).toEqual([]);
  });

  it("undoes a change still waiting for a version to be saved once it's made", async () => {
    let saved = () => {};
    const { dialog, studio, labels, theme, session, user } = onButton(
      new Promise((resolve) => {
        saved = resolve;
      }),
    );
    await user.selectOptions(dialog().getByRole("combobox", { name: "Corners" }), "full");
    // Leaves the field, which writes the change: it waits, as does the undo.
    await user.tab();
    act(() => void runHistoryCommand(session, "undo"));
    expect(labels()).toEqual([]);

    await act(async () => saved());
    await waitFor(() => expect(session.history.state.getState().cursor).toBe(0));
    expect(labels()).toEqual(["Changed the theme's look for Button"]);
    expect(theme().looks).toBeUndefined();
    expect(studio.getState().draft).toBeUndefined();
  });

  it("writes a run still open before another kind shows, before closing, and before an undo", async () => {
    const { studio, kinds, labels, theme, session, user } = onButton();
    const run = { type: "Button", item: "Button", change: { lookCorners: "full" } };

    act(() => studio.setState({ draft: run }));
    await user.selectOptions(kinds(), "Card");
    await waitFor(() => expect(studio.getState().kind).toBe("Card"));
    expect(theme().looks).toEqual({ Button: { lookCorners: "full" } });

    // Undo with a run open writes it, then undoes it: the person sees their change reversed.
    act(() =>
      studio.setState({
        kind: "Button",
        draft: { ...run, change: { lookShadow: "large" } },
      }),
    );
    act(() => void runHistoryCommand(session, "undo"));
    // Written as a step, then undone: back as it was, with the run's step to redo.
    await waitFor(() => expect(theme().looks).toEqual({ Button: { lookCorners: "full" } }));
    expect(labels()).toEqual([
      "Changed the theme's look for Button",
      "Changed the theme's look for Button",
    ]);

    act(() => studio.setState({ draft: { ...run, change: { lookBorder: "thick" } } }));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(studio.getState().open).toBe(false));
    expect(theme().looks).toEqual({ Button: { lookCorners: "full", lookBorder: "thick" } });
  });

  it("says nothing after a change to a kind the site has none of yet", async () => {
    const { kinds, notices, labels, user } = onButton();
    await user.selectOptions(kinds(), "Gallery");
    const gallery = within(screen.getByRole("region", { name: "Gallery" }));
    await user.selectOptions(gallery.getByRole("combobox", { name: "Shadow" }), "large");
    await waitFor(() => expect(labels()).toEqual(["Changed the theme's look for Gallery"]));
    expect(notices).toEqual([]);
  });

  it("changes Desktop's value of a look set per device, keeping Tablet's and Mobile's", async () => {
    const site = starterSite();
    site.theme.looks = {
      Button: { lookShadow: { $responsive: { desktop: "large", mobile: "none" } } },
    };
    const session = sessionWith(site);
    const studio = createStudio();
    studio.setState({ open: true, section: "components", kind: "Button" });
    render(<ThemeStudio {...themeStudioPropsForTest()} session={session} studio={studio} />);
    const button = within(screen.getByRole("region", { name: "Button" }));
    const user = userEvent.setup({ delay: null });

    expect(button.getByText(/^Set per device/)).toBeDefined();
    await user.selectOptions(button.getByRole("combobox", { name: "Shadow" }), "medium");

    await waitFor(() =>
      expect(session.history.document.getState().theme.looks).toEqual({
        Button: { lookShadow: { $responsive: { desktop: "medium", mobile: "none" } } },
      }),
    );
  });

  it("gives a gradient's direction its colours, Brand to Accent, in the same step (CT-10)", async () => {
    const { button, labels, theme, user } = onButton();
    // No colour rows while the gradient has no direction.
    expect(button().queryByText("Gradient starts with")).toBeNull();

    await user.selectOptions(button().getByRole("combobox", { name: "Gradient" }), "toRight");
    expect(button().getByText("Gradient starts with")).toBeDefined();

    await waitFor(() => expect(labels()).toEqual(["Changed the theme's look for Button"]));
    expect(theme().looks).toEqual({
      Button: {
        lookGradientDirection: "toRight",
        lookGradientFrom: "primary",
        lookGradientTo: "secondary",
      },
    });
  });

  it("offers your colours in a look's colour fields, but no one-off (TC-1b, ADR 0009)", async () => {
    const { session, button, theme, user } = onButton();
    act(() =>
      session.edit("root", "Added colour “Harbour blue”", (draft) => {
        draft.theme.ownColors = [
          { id: "csky", name: "Harbour blue", color: { l: 0.62, c: 0.14, h: 240 } },
        ];
      }),
    );
    // Every colour field of the look lists it under Your colours; none offers another colour.
    const yours = button().getAllByRole("radio", { name: "Harbour blue" });
    expect(yours.length).toBeGreaterThan(0);
    expect(button().getAllByText("Your colours").length).toBe(yours.length);
    expect(button().queryByRole("radio", { name: "Another colour…" })).toBeNull();

    const [first] = yours;
    if (first === undefined) throw new Error("no colour field");
    await user.click(first);
    await waitFor(() => expect(JSON.stringify(theme().looks?.Button)).toContain('"own-csky"'));
  });

  it("offers a subtitle's look for a kind that can draw one, though its text starts off (#2947)", async () => {
    const { dialog, user } = setUp("components");
    const subtitle = async (kind: string) => {
      const choice = dialog().getByRole("combobox", { name: "Section or element to style" });
      await user.selectOptions(choice, kind);
      const look = within(dialog().getByRole("region", { name: kind }));
      expect(look.getByLabelText("Title colour"), kind).toBeDefined();
      return look.queryAllByLabelText(/^Subtitle/).length;
    };

    expect(await subtitle("Testimonials")).toBe(5);
    expect(await subtitle("Features")).toBe(5);
    expect(await subtitle("Logos")).toBe(0);
  });

  it("shows the card style as the Card look, changed at once", async () => {
    const { dialog, labels, theme, user } = setUp("components");

    await user.selectOptions(
      dialog().getByRole("combobox", { name: "Section or element to style" }),
      "Card",
    );
    const card = within(dialog().getByRole("region", { name: "Card" }));
    expect(card.getByText("The cards in Features, Stats, Team and Testimonials.")).toBeDefined();
    await user.selectOptions(card.getByRole("combobox", { name: "Card style" }), "raised");

    expect(theme().cards.style).toBe("raised");
    expect(labels()).toEqual(["Changed card style"]);
  });
});

describe("Theme Studio's colours outside your theme (5.32, TC-4)", () => {
  /** Studio on Colours, with a Heading on the home page in one-off `#1f6feb`: in Advanced mode,
   * which names a one-off by its hex (#1738). */
  function withOneOff(siteWide: ThemeStudioProps["siteWide"] = siteWideForTest()) {
    const site = starterSite();
    site.pages[site.homePageId]?.doc.content.push({
      type: "Heading",
      props: { id: "blue-heading", text: "Blue", color: "[#1f6feb]" },
    });
    const session = sessionWith(site);
    const studio = createStudio();
    studio.setState({ open: true, section: "colors" });
    render(
      <ThemeStudio
        {...themeStudioPropsForTest()}
        siteWide={siteWide}
        session={session}
        studio={studio}
      />,
      { wrapper: atLevel("advanced") },
    );
    return { session, studio, user: userEvent.setup({ delay: null }) };
  }

  it("says an add waits for a version once, in its bar, and why Add is off (#1949, #2011)", async () => {
    // A version being saved first, which never finishes: the add waits.
    const { user } = withOneOff({
      ...siteWideForTest(),
      savingFirst: () => true,
      beforeUnaskedChange: () => new Promise<void>(() => undefined),
    });
    const listed = screen.getByRole("listitem", { name: "#1f6feb" });
    await user.click(within(listed).getByRole("button", { name: "Add to Your Colours…" }));
    await user.click(within(listed).getByRole("button", { name: "Add to Your Colours" }));

    const form = within(listed).getByRole("form");
    expect(
      within(form)
        .getByRole("button", { name: "Add to Your Colours" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
    expect(within(form).queryByRole("status")).toBeNull();
    // The bar's note is still there, outside the list.
    expect(screen.getAllByRole("status").some((each) => !listed.contains(each))).toBe(true);
  });

  it("lists the site's one-offs and goes to a use: Studio closes, the element selected", async () => {
    const { session, studio, user } = withOneOff();
    const listed = screen.getByRole("listitem", { name: "#1f6feb" });
    const use = within(listed).getByRole("button", { name: /^Show Heading on / });

    await user.click(use);

    expect(studio.getState().open).toBe(false);
    expect(session.ui.getState().nodeId).toBe("blue-heading");
  });

  it("lists a use it can't go to as text, and stays open: a shared section placed on no page", () => {
    const site = starterSite();
    const hours = "hours" as SharedSectionId;
    site.sharedSections[hours] = {
      id: hours,
      name: "Hours",
      section: {
        type: "Section",
        props: {
          id: "s",
          content: [{ type: "Heading", props: { id: "h", text: "Hours", color: "[#c0392b]" } }],
        },
      },
    };
    const studio = createStudio();
    studio.setState({ open: true, section: "colors" });
    render(
      <ThemeStudio {...themeStudioPropsForTest()} session={sessionWith(site)} studio={studio} />,
      {
        wrapper: atLevel("advanced"),
      },
    );

    const where = within(screen.getByRole("listitem", { name: "#c0392b" })).getByRole("list", {
      name: "Where #c0392b is used",
    });
    expect(within(where).queryByRole("button")).toBeNull();
    expect(where.textContent).toContain("(not on any page)");
    expect(studio.getState().open).toBe(true);
  });

  it("writes a run still open in Sections and elements first, then goes to the use", async () => {
    const { session, studio, user } = withOneOff();
    act(() =>
      studio.setState({
        draft: { type: "Button", item: "Button", change: { lookCorners: "full" } },
      }),
    );
    await user.click(
      within(screen.getByRole("listitem", { name: "#1f6feb" })).getByRole("button", {
        name: /^Show Heading on /,
      }),
    );

    await waitFor(() => expect(studio.getState().open).toBe(false));
    expect(session.history.document.getState().theme.looks).toEqual({
      Button: { lookCorners: "full" },
    });
    expect(session.ui.getState().nodeId).toBe("blue-heading");
  });
});
