import type { Meta, StoryObj } from "@storybook/react-vite";
import { expectWrapsInside } from "@webforge/editor-ui/stories";
import { t } from "@webforge/i18n";
import { screen } from "storybook/test";
import { WhileAwayDialog } from "./WhileAwayDialog.js";

const meta = {
  title: "AI/WhileAwayDialog",
  component: WhileAwayDialog,
  args: {
    open: true,
    onShowPage: () => undefined,
    onUndoAll: () => undefined,
    onClose: () => undefined,
  },
} satisfies Meta<typeof WhileAwayDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Claude Desktop worked without asking while the person was away (5.36, UA-3): its changes by
 * page, each page's name showing it, those on every page apart, and Undo All.
 */
export const Changes: Story = {
  args: {
    apps: [
      {
        app: "Claude Desktop",
        firstAt: 0,
        pages: [
          {
            pageId: "home",
            title: "Home",
            changes: ["Edited Hero text", "Added Testimonials", "Edited Testimonials text"],
          },
          { pageId: "menu", title: "Menu", changes: ["Added page 'Menu'", "Added Gallery"] },
          { pageId: null, title: "Every page", changes: ["Changed the theme"] },
        ],
      },
    ],
  },
};

/** Undo All under way: the buttons wait for it. */
export const UndoingAll: Story = {
  args: { ...Changes.args, apps: Changes.args?.apps ?? [], undoing: "Claude Desktop" },
};

/** A page's title of more than the sixty characters a screen is checked with (ui-rules §4). */
const LONG_TITLE = "Seasonal menus, catering and private parties at Rosa's Bakery";

/**
 * A page with a long title (#2695): its Show link wraps inside the dialog's column, each line
 * starting at the first one's left edge, rather than run past it.
 */
export const LongPageTitle: Story = {
  args: {
    apps: [
      {
        app: "Claude Desktop",
        firstAt: 0,
        pages: [
          {
            pageId: "seasonal",
            title: LONG_TITLE,
            changes: ["Edited Hero text", "Added Gallery"],
          },
          { pageId: "home", title: "Home", changes: ["Edited Hero text"] },
        ],
      },
    ],
  },
  play: async () => {
    const show = await screen.findByRole("button", {
      name: t("ai.away.showPage", { page: LONG_TITLE }),
    });
    expectWrapsInside(show, "h4");
  },
};
