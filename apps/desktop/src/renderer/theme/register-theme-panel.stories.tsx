import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { starterSite } from "../../shared/starter-site.js";
import { SIDE_MIN_PX } from "../shell/narrow-window.js";
import { panelStory, scrollToTop } from "../testing/stories.js";
import { ownThemesForTest, paleBrand, themePanelDepsForTest } from "../testing/theme-fixtures.js";
import { registerThemePanel } from "./register-theme-panel.js";

// The Theme tab as registerThemePanel adds it, with its Theme Studio button.
const meta = { title: "Panels/Registered/Theme" } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

/** As the area registers it, on a new site's starter page: no codes as it opens (TS-20). */
export const Theme: Story = panelStory((panels, session) =>
  registerThemePanel(panels, session, themePanelDepsForTest()),
);

/** My themes couldn't be read (#3162): said under the list, which holds the others. */
export const OwnThemesUnread: Story = panelStory((panels, session) => {
  const ownThemes = ownThemesForTest([], { unread: true });
  void ownThemes.refresh();
  return registerThemePanel(panels, session, { ...themePanelDepsForTest(), ownThemes });
});

/** The file My themes is in is damaged (#3165): said with no Try Again, which wouldn't mend it. */
export const OwnThemesDamaged: Story = panelStory((panels, session) => {
  const ownThemes = ownThemesForTest([], { damaged: true });
  void ownThemes.refresh();
  return registerThemePanel(panels, session, { ...themePanelDepsForTest(), ownThemes });
});

/** A brand colour hard to read, in words, with a darker shade one click away (#1174). */
export const HardToRead: Story = panelStory(
  (panels, session) => registerThemePanel(panels, session, themePanelDepsForTest()),
  { site: paleBrand() },
);

/** `site`'s tab with the group `name`, which starts folded, open and at its top. */
const withGroupOpen = (name: string, site = paleBrand()): Story => ({
  ...panelStory((panels, session) => registerThemePanel(panels, session, themePanelDepsForTest()), {
    site,
  }),
  play: async ({ canvasElement }) => {
    const heading = await within(canvasElement).findByRole("button", { name });
    await userEvent.click(heading);
    await scrollToTop(heading);
  },
});

/** Every colour, with codes and ratios, in either mode (TS-20). */
export const EveryColour: Story = withGroupOpen("Every colour");

/** A size for each kind of text, in px, in either mode (TS-20). */
export const EachTextSize: Story = withGroupOpen("Size of each kind of text");

/** Reversed sections' colours, with codes and ratios (TS-23). */
export const ReversedSections: Story = withGroupOpen("Reversed sections");

/** Each kind of text's weight and line height (TS-23). */
export const WeightAndLineHeight: Story = withGroupOpen("Weight and line height");

/** Colours from an image, before one is chosen (TS-23). */
export const ImageColours: Story = withGroupOpen("Colours from an image");

/** A site with colours of the person's own, one hard to read as text, and one outside the theme. */
function ownColours() {
  const site = starterSite();
  site.theme.ownColors = [
    { id: "sign", name: "Shop sign green", color: { l: 0.45, c: 0.1, h: 150 } },
    {
      id: "cream",
      name: "Cream from the menus and window boards",
      color: { l: 0.95, c: 0.03, h: 90 },
    },
  ];
  site.pages[site.homePageId]?.doc.content.push({
    type: "Section",
    props: { id: "one", lookBackground: "[#1f6feb]", content: [] },
  });
  return site;
}

/** Your colours, and those outside the theme (TS-23). */
export const YourColours: Story = withGroupOpen("Your colours", ownColours());

/**
 * The right column at its narrowest, every group open. A name too long for its line is
 * _Edit/EditPanel_'s Long Group Name: these fit in the font the stories are drawn in.
 */
export const Narrowest: Story = {
  ...panelStory((panels, session) => registerThemePanel(panels, session, themePanelDepsForTest()), {
    width: SIDE_MIN_PX,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const longest = await canvas.findByRole("button", { name: "Size of each kind of text" });
    // The groups' headings alone: a colour's swatch is a button that opens too.
    for (const folded of canvasElement.querySelectorAll(
      '[data-field-group-heading] > button[aria-expanded="false"]',
    )) {
      await userEvent.click(folded);
    }
    await scrollToTop(longest);
  },
};

/** Every colour at the right column's narrowest: each code shows whole, under its swatch if need be. */
export const EveryColourNarrowest: Story = {
  ...panelStory((panels, session) => registerThemePanel(panels, session, themePanelDepsForTest()), {
    width: SIDE_MIN_PX,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const heading = await canvas.findByRole("button", { name: "Every colour" });
    await userEvent.click(heading);
    await scrollToTop(heading);
    const codes = canvas.getAllByRole<HTMLInputElement>("textbox", { name: /hex code$/i });
    await expect(codes.filter((code) => code.scrollWidth > code.clientWidth)).toEqual([]);
  },
};

/** A site whose one colour of the person's own, with a long name, is the nearest to a one-off. */
function longNamed() {
  const site = ownColours();
  site.theme.ownColors = site.theme.ownColors?.filter(({ id }) => id === "cream");
  return site;
}

/** `site`'s Your colours, open, at the column's narrowest. */
const yourColoursNarrowest = (
  site: ReturnType<typeof ownColours>,
  play: (canvas: ReturnType<typeof within>) => Promise<void>,
): Story => ({
  ...panelStory((panels, session) => registerThemePanel(panels, session, themePanelDepsForTest()), {
    site,
    width: SIDE_MIN_PX,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const heading = await canvas.findByRole("button", { name: "Your colours" });
    await userEvent.click(heading);
    await scrollToTop(heading);
    await play(canvas);
    for (const section of canvasElement.querySelectorAll(
      '[data-field^="own"], [data-field^="oneOff"]',
    )) {
      const edge = section.getBoundingClientRect().right;
      const past = [...section.querySelectorAll("button, input")].filter(
        (each) => each.getBoundingClientRect().right > edge,
      );
      await expect(past).toEqual([]);
    }
  },
});

/** Your colours' own list at the column's narrowest: nothing leaves the column. */
export const YourColoursNarrowest: Story = yourColoursNarrowest(ownColours(), async (canvas) => {
  await canvas.findByRole("textbox", { name: "Shop sign green: its name" });
});

/** One outside the theme there: a long name's button wraps, and *Add to Your Colours* is open. */
export const OutsideYourThemeNarrowest: Story = yourColoursNarrowest(
  longNamed(),
  async (canvas) => {
    await canvas.findByRole("button", { name: /^Use “Cream from the menus/ });
    await userEvent.click(canvas.getByRole("button", { name: "Add to Your Colours…" }));
    await canvas.findByRole("button", { name: "Add to Your Colours" });
    await scrollToTop(canvas.getByRole("heading", { name: "Colours outside your theme" }));
  },
);
