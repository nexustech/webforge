import type { Meta, StoryObj } from "@storybook/react-vite";
import { LOADING_DELAY_MS } from "@webforge/editor-ui";
import { takingClicks } from "@webforge/editor-ui/stories";
import { DEFAULT_THEME, themeIdSchema } from "@webforge/model";
import { themePreset } from "@webforge/themes";
import { userEvent, within } from "storybook/test";
import type { OwnTheme } from "../../../shared/ipc/themes.js";
import { starterSite } from "../../../shared/starter-site.js";
import { fakeFonts } from "../../testing/fake-fonts.js";
import { siteWideForTest } from "../../testing/fixtures.js";
import { itemPreviewsForTest } from "../../testing/item-previews.js";
import { dialogStory, scrollToTop } from "../../testing/stories.js";
import { ownThemesForTest } from "../../testing/theme-fixtures.js";
import { createStudio, type StudioSection } from "./studio-state.js";
import { ThemeStudio } from "./ThemeStudio.js";

// Theme Studio (2.3b, F-DS-7), open on each of its sections, on a new site's theme, in a window of
// 1280 × 800 px and some in one of 1920 × 1080 (CT-11).
const meta = { title: "Dialogs/Theme Studio", tags: ["full-window"] } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

/** Theme Studio open on `section`, with a preview strip but on Themes. */
const openOn = (section: StudioSection): Story =>
  dialogStory((session) => {
    const studio = createStudio();
    studio.setState({ open: true, section });
    return (
      <ThemeStudio
        session={session}
        studio={studio}
        siteWide={siteWideForTest()}
        ownThemes={ownThemesForTest()}
        itemPreviews={itemPreviewsForTest}
        fonts={fakeFonts}
      />
    );
  });

/** The themes as cards, live in their own colours, fonts and corners; the site's marked. */
export const Themes: Story = openOn("themes");

/**
 * Every colour, the page's and reversed sections' side by side, with shades and warnings, under a
 * sample page in the theme.
 */
export const Colours: Story = openOn("colors");

/** Colours at 1920 × 1080 px: the dialog fills the window (CT-11). */
export const ColoursWide: Story = { ...openOn("colors"), tags: ["wide-window"] };

/** A new site with a Heading on its home page in a colour outside its theme. */
function withOneOff() {
  const site = starterSite();
  site.pages[site.homePageId]?.doc.content.push({
    type: "Heading",
    props: { id: "blue-heading", text: "Blue", color: "[#1f6feb]" },
  });
  return site;
}

/**
 * Colours outside your theme, Add to Your Colours pressed while a version of the site is saved
 * first (#1949, #2011): Add and Not Now off, saying why, and Studio's bar saying *Saving a version
 * first…* once a second has passed. The form doesn't say it again.
 */
export const ColoursAddingWhileSavingFirst: Story = {
  ...dialogStory(
    (session) => {
      const studio = createStudio();
      studio.setState({ open: true, section: "colors" });
      return (
        <ThemeStudio
          session={session}
          studio={studio}
          // A version being saved first, which never finishes: the add waits.
          siteWide={{
            ...siteWideForTest(),
            savingFirst: () => true,
            beforeUnaskedChange: () => new Promise<void>(() => undefined),
          }}
          ownThemes={ownThemesForTest()}
          itemPreviews={itemPreviewsForTest}
          fonts={fakeFonts}
        />
      );
    },
    { site: withOneOff() },
  ),
  play: async () => {
    const page = within(document.body);
    const offer = await page.findByRole("button", { name: "Add to Your Colours…" });
    await scrollToTop(offer.closest("li") ?? offer);
    await userEvent.click(await takingClicks(offer));
    await userEvent.click(await page.findByRole("button", { name: "Add to Your Colours" }));
    await new Promise((resolve) => setTimeout(resolve, LOADING_DELAY_MS + 200));
  },
};

/** The text styles, each shown in itself, and the links' underline. */
export const Text: Story = openOn("text");

/** The other styles by group, the corner and shadow scales as samples. */
export const Styles: Story = openOn("styles");

/** One of the person's own themes, from `preset`, named `name`. */
function mine(preset: string, id: string, name: string): OwnTheme {
  return {
    ...structuredClone(themePreset(preset) ?? DEFAULT_THEME),
    own: { id: themeIdSchema.parse(id), name },
  };
}

/** My themes (2.23): the person's own first, with Rename and Delete, after New theme. */
export const MyThemes: Story = dialogStory((session) => {
  const studio = createStudio();
  studio.setState({ open: true, section: "themes" });
  const ownThemes = ownThemesForTest([
    mine("bistro", "theme0000000000a", "Bakery"),
    mine("clarity", "theme0000000000b", "Corner shop"),
  ]);
  return (
    <ThemeStudio
      itemPreviews={itemPreviewsForTest}
      fonts={fakeFonts}
      session={session}
      studio={studio}
      siteWide={siteWideForTest()}
      ownThemes={ownThemes}
    />
  );
});

/** Sections and elements on `kind`, for a site whose theme has a look for Buttons. */
const componentsOn = (kind: string): Story =>
  dialogStory(
    (session) => {
      const studio = createStudio();
      studio.setState({ open: true, section: "components", kind });
      return (
        <ThemeStudio
          session={session}
          studio={studio}
          siteWide={siteWideForTest()}
          ownThemes={ownThemesForTest()}
          itemPreviews={itemPreviewsForTest}
          fonts={fakeFonts}
        />
      );
    },
    {
      site: {
        ...starterSite(),
        theme: {
          ...starterSite().theme,
          looks: { Button: { lookCorners: "full", lookShadow: "large", lookWeight: "bold" } },
        },
      },
    },
  );

/**
 * The Button's look set, beside the theme's button tokens, its fields in one column beside the
 * preview (H3); the kinds by category in the bar at the top.
 */
export const SectionsAndElements: Story = componentsOn("Button");

/** Sections and elements at 1920 × 1080 px: the preview wider beside the look's groups (H3). */
export const SectionsAndElementsWide: Story = { ...componentsOn("Button"), tags: ["wide-window"] };

/** Sections and elements in the app's smallest window, 960 × 600 px: one preview at a time (H3). */
export const SectionsAndElementsShort: Story = {
  ...componentsOn("Button"),
  tags: ["short-window"],
};

/** The theme's card style, as the Card look. */
export const SectionsAndElementsCard: Story = componentsOn("Card");
