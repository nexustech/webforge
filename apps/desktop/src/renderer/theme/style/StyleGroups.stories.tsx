import type { Meta, StoryObj } from "@storybook/react-vite";
import type { NodeDoc, SiteDoc } from "@webforge/model";
import { within } from "storybook/test";
import { starterSite } from "../../../shared/starter-site.js";
import { preferencesForTest } from "../../testing/fixtures.js";
import { stylePreviewsForTest } from "../../testing/item-previews.js";
import { dialogStory, scrollToTop } from "../../testing/stories.js";
import { itemCssForTest, themeAsksForTest } from "../../testing/theme-fixtures.js";
import { StyleDialog } from "./StyleDialog.js";
import { openStyle } from "./style-apply.js";
import { createStyleDialog } from "./style-state.js";

// Style this ‹kind›…'s deeper groups (3.13b, CT-2), one story each: the dialog open on an item
// with values in that group, scrolled to it, in a window of 1280 × 800 px, which it fills (CT-11).
// The previews draw with the canvas's CSS compiler, which Storybook doesn't have: their places
// show.
const meta = { title: "Dialogs/Style This/Groups", tags: ["full-window"] } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

/** What a story styles. */
type Styled = "hero" | "button" | "logos";

/** A page with a Hero, a Button and a Logos section, `values` set on the one `item`. */
function site(item: Styled, values: Readonly<Record<string, unknown>>): SiteDoc {
  const made = starterSite();
  const home = made.pages[made.homePageId];
  const button: NodeDoc = {
    type: "Button",
    props: { id: "button", label: "Book a table", link: "", ...(item === "button" ? values : {}) },
  };
  if (home !== undefined) {
    home.doc.content = [
      {
        type: "Hero",
        props: {
          id: "hero",
          title: "Rosa's Bakery",
          text: "Fresh bread every morning",
          ...(item === "hero" ? values : {}),
        },
      },
      { type: "Section", props: { id: "s", content: [button] } },
      {
        type: "Logos",
        props: { id: "logos", title: "Who we work with", ...(item === "logos" ? values : {}) },
      },
    ];
  }
  return made;
}

/** The dialog open on `item` with `values`, scrolled to the group named `group`. */
const groupStory = (
  item: Styled,
  group: string,
  values: Readonly<Record<string, unknown>>,
): Story => ({
  ...dialogStory(
    (session) => {
      session.select(item);
      const state = createStyleDialog();
      state.setState({ open: true, since: openStyle(session), scope: "this" });
      return (
        <StyleDialog
          session={session}
          state={state}
          asks={themeAsksForTest()}
          preferences={preferencesForTest()}
          itemPreviews={stylePreviewsForTest}
          itemCss={itemCssForTest()}
        />
      );
    },
    { site: site(item, values) },
  ),
  play: async ({ canvasElement }) => {
    // By its name, which leaves out the dot that marks a changed group (#1835).
    const dialog = await within(canvasElement.ownerDocument.body).findByRole("dialog");
    const heading = await within(dialog).findByRole("button", { name: group, expanded: true });
    await scrollToTop(heading);
  },
});

/** Background (CT-4): a gradient between two theme colours, across. */
export const Background: Story = groupStory("button", "Background", {
  lookGradientDirection: "toRight",
  lookGradientFrom: "primary",
  lookGradientTo: "accent-300",
});

/** Border, a side of its own with a dashed line, and Corners, one by one. */
export const BorderAndCorners: Story = groupStory("button", "Border", {
  lookBorderBottom: "thick",
  lookBorderStyle: "dashed",
  lookCornerTopLeft: "large",
  lookCornerBottomRight: "none",
});

/** Shadow, inside the edges; and Spacing, the element's padding and margin (CT-5). */
export const ShadowAndSpacing: Story = groupStory("button", "Shadow", {
  lookShadow: "medium",
  lookShadowInner: true,
  lookPadding: "l",
  margin: { top: "m" },
});

/** Title: a section's title colour and its subtitle's look. */
export const Title: Story = groupStory("hero", "Title", {
  lookTitleColor: "primary",
  lookSubtitleSize: "h5",
  lookSubtitleCase: "uppercase",
});

/** Title, on a section that draws no subtitle: the title's settings alone (#2947). */
export const TitleWithoutSubtitle: Story = groupStory("logos", "Title", {
  lookTitleColor: "primary",
});

/** When hovered: 2.28's effect, with a colour of its own. */
export const WhenHovered: Story = groupStory("button", "When hovered", {
  hover: "lift",
  lookHoverColor: "secondary",
});
