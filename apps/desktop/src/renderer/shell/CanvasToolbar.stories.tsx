import type { Meta, StoryObj } from "@storybook/react-vite";
import type { PageId } from "@webforge/model";
import { userEvent, within } from "storybook/test";
import { CANVAS_TOOLBAR } from "../testing/canvas-toolbar-props.js";
import { LONG_NAMES } from "../testing/fixtures.js";
import { CanvasToolbar, type CanvasToolbarProps } from "./CanvasToolbar.js";

/** The toolbar in `width` pixels of the title bar's second row, which gives it its height and fill. */
function InRow({ width, ...toolbar }: CanvasToolbarProps & { readonly width: number }) {
  return (
    <div style={{ width }} className="h-9 border-b border-border-strong bg-toolbar text-foreground">
      <CanvasToolbar {...toolbar} />
    </div>
  );
}

const meta = {
  title: "Shell/CanvasToolbar",
  component: CanvasToolbar,
  args: CANVAS_TOOLBAR,
  // As wide as it is in a 1280 px window.
  render: (args) => <InRow width={760} {...args} />,
} satisfies Meta<typeof CanvasToolbar>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The Desktop view. */
export const Desktop: Story = {};

/** A custom width at a chosen zoom: no device view is chosen. */
export const CustomWidth: Story = {
  args: { viewport: 900, zoom: 0.75, size: { width: 900, height: 2400, zoom: 0.75 } },
};

/** Before the canvas has shown the page: no size yet. */
export const SizeUnknown: Story = { args: { size: null } };

/**
 * The toolbar narrower (#1008), as smaller windows and wider side columns leave it: the controls
 * that don't fit move into the View menu, never Desktop, Tablet or Mobile.
 */
const at = (width: number): Story => ({
  render: (args) => <InRow width={width} {...args} />,
});

/** 640 px: the size read-out is an icon, its device list behind it. */
export const At640: Story = at(640);

/** 542 px: the width box is in the View menu too. */
export const At542: Story = at(542);

/** 478 px: Zoom In, Zoom Out and Rotate are in the View menu too. */
export const At478: Story = at(478);

/** 384 px, the toolbar at the smallest window: the page list narrower. */
export const AtSmallestWindow: Story = at(384);

/**
 * 478 px with the View menu open, at the largest zoom and a width that's no device's: Zoom In and
 * Rotate are off, each saying why under its name (#2251).
 */
export const ViewMenuWithItemsOff: Story = {
  ...at(478),
  // 777 px: no device's width, nor a device's height turned on its side (900 px is one).
  args: { viewport: 777, zoom: 2, size: { width: 777, height: 2400, zoom: 2 } },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "View" }));
    // The menu is drawn outside the story's root.
    await within(canvasElement.ownerDocument.body).findByRole("menuitem", { name: /^Rotate/ });
  },
};

/** Pages with these titles, the first shown. */
const shownFirst = (titles: readonly string[]) => ({
  pages: titles.map((title, at) => ({ id: `page-${at}` as PageId, title })),
  shownPageId: "page-0" as PageId,
});

/**
 * A title of 20 characters at the smallest window (#1769): whole, as the toolbar folds its
 * other controls into the View menu first.
 */
export const TwentyCharacterTitle: Story = {
  ...at(384),
  args: shownFirst(["Opening hours & map", "Home"]),
};

/** A longer title (#1769): cut with an ellipsis at 20 characters, and whole in a tooltip. */
export const LongPageTitle: Story = {
  ...at(384),
  args: shownFirst([LONG_NAMES.page, "Home"]),
};
