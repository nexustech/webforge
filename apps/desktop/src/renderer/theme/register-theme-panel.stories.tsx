import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";
import { starterSite } from "../../shared/starter-site.js";
import { SIDE_MIN_PX } from "../shell/narrow-window.js";
import { panelStory, scrollToTop } from "../testing/stories.js";
import { themePanelDepsForTest } from "../testing/theme-fixtures.js";
import { registerThemePanel } from "./register-theme-panel.js";

// The Theme tab as registerThemePanel adds it, with its Theme Studio button.
const meta = { title: "Panels/Registered/Theme" } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

/** As the area registers it, on a new site's starter page: no codes as it opens (TS-20). */
export const Theme: Story = panelStory((panels, session) =>
  registerThemePanel(panels, session, themePanelDepsForTest()),
);

/** A starter site whose brand colour is too pale to read on the page. */
function paleBrand() {
  const site = starterSite();
  site.theme.colors.primary = { l: 0.85, c: 0.08, h: 277 };
  return site;
}

/** A brand colour hard to read, in words, with a darker shade one click away (#1174). */
export const HardToRead: Story = panelStory(
  (panels, session) => registerThemePanel(panels, session, themePanelDepsForTest()),
  { site: paleBrand() },
);

/** The tab with the group `name`, which starts folded, open and at its top. */
const withGroupOpen = (name: string): Story => ({
  ...panelStory((panels, session) => registerThemePanel(panels, session, themePanelDepsForTest()), {
    site: paleBrand(),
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
    for (const folded of canvas.queryAllByRole("button", { expanded: false })) {
      await userEvent.click(folded);
    }
    await scrollToTop(longest);
  },
};
