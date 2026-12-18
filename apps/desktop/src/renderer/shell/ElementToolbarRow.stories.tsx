import type { Meta, StoryObj } from "@storybook/react-vite";
import type { Crumb } from "../editor/breadcrumbs.js";
import { BREADCRUMB_LINE_CLASS, BreadcrumbSteps } from "../editor/CanvasBreadcrumbs.js";
import { LONG_NAMES } from "../testing/fixtures.js";
import { ColumnsTools } from "../toolbars/ColumnsToolbar.js";
import { FooterTools } from "../toolbars/FooterToolbar.js";
import { MobileMenuToggle } from "../toolbars/HeaderToolbar.js";
import { HeadingLevelToolbar } from "../toolbars/HeadingToolbar.js";
import { ListItemsToolbar } from "../toolbars/ListToolbar.js";
import { ElementToolbarRow } from "./ElementToolbarRow.js";

/** The steps to the selected element: the page, its Section and the element. */
const CRUMBS: readonly Crumb[] = [
  { id: null, label: "Home" },
  { id: "section-1", label: "Section" },
  { id: "columns-1", label: "Columns" },
];

const meta = {
  title: "Shell/ElementToolbarRow",
  component: ElementToolbarRow,
  // At the breadcrumb line's right end (UI5b), as wide as the canvas in a 1280 px window, after
  // the line's own steps.
  render: (args, { parameters }) => (
    <div className={BREADCRUMB_LINE_CLASS} style={{ width: parameters.lineWidth ?? 760 }}>
      <BreadcrumbSteps
        crumbs={parameters.crumbs ?? CRUMBS}
        onSelect={() => undefined}
        onOutline={() => undefined}
      />
      <ElementToolbarRow {...args} />
    </div>
  ),
} satisfies Meta<typeof ElementToolbarRow>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A Heading selected: its level, centred (SP-4). */
export const HeadingSelected: Story = {
  args: { children: <HeadingLevelToolbar value="medium" onChange={() => undefined} /> },
};

/** A List item selected: an item before or after it, or at the List's end (SP-4). */
export const ListItemSelected: Story = {
  args: { children: <ListItemsToolbar itemSelected onAdd={() => undefined} /> },
};

/** The List itself selected: an item at its end only. */
export const ListSelected: Story = {
  args: { children: <ListItemsToolbar itemSelected={false} onAdd={() => undefined} /> },
};

/** What every Columns story's toolbar does: nothing, in a story. */
const columnsActions = {
  onAdd: () => undefined,
  onRemove: () => undefined,
  onLayout: () => undefined,
  onOutlines: () => undefined,
} as const;

/** A Columns selected (2.17): three columns, the middle one wide on Desktop, outlines shown. */
export const ColumnsSelected: Story = {
  args: {
    children: (
      <ColumnsTools
        count={3}
        canAdd
        layout="wideMiddle"
        device="desktop"
        outlines
        {...columnsActions}
      />
    ),
  },
};

/**
 * A Columns selected in a 960 × 600 window, whose canvas is about 385 px wide (#1577): the
 * toolbar's group names for a screen reader only, and *Show column outlines* in its "…" menu.
 */
export const ColumnsNarrow: Story = {
  parameters: { lineWidth: 385 },
  args: {
    children: (
      <ColumnsTools
        count={3}
        canAdd
        layout="wideMiddle"
        device="desktop"
        outlines
        {...columnsActions}
      />
    ),
  },
};

/** One column, which can't be removed; one layout only, on Mobile; outlines off. */
export const ColumnsOne: Story = {
  args: {
    children: (
      <ColumnsTools
        count={1}
        canAdd
        layout="equal"
        device="mobile"
        outlines={false}
        {...columnsActions}
      />
    ),
  },
};

/** Four columns, as many as a Columns holds: no more can be added. */
export const ColumnsFull: Story = {
  args: {
    children: (
      <ColumnsTools
        count={4}
        canAdd={false}
        layout="stacked"
        device="tablet"
        outlines
        {...columnsActions}
      />
    ),
  },
};

/** The Header selected in the Mobile view (UX-26): its menu shown open on the canvas. */
export const HeaderMobileMenu: Story = {
  args: { children: <MobileMenuToggle pressed onChange={() => undefined} /> },
};

/** What the Footer's toolbar does, in a story: nothing. */
const footerActions = {
  onStart: () => undefined,
  onAdd: () => undefined,
  onRemove: () => undefined,
} as const;

/** The Footer selected (HF-4, 5.39): *Start from* a preset, and two columns of three. */
export const FooterSelected: Story = {
  args: { children: <FooterTools count={2} {...footerActions} /> },
};

/** A Footer of its text alone: no column to remove. */
export const FooterNoColumns: Story = {
  args: { children: <FooterTools count={0} {...footerActions} /> },
};

/**
 * A page with a long name, at the narrow line (#1731): its step is cut, and whole in a tooltip on
 * pointing at it and on the keyboard's focus.
 */
export const LongPageName: Story = {
  parameters: {
    lineWidth: 385,
    crumbs: [{ id: null, label: LONG_NAMES.page }, ...CRUMBS.slice(1)],
  },
  args: { children: <HeadingLevelToolbar value="medium" onChange={() => undefined} /> },
};

/**
 * Steps that start with a wide letter, squeezed at the narrow line beside the Columns toolbar
 * (#1890): each still shows its "W" and the whole ellipsis.
 */
export const WideLetters: Story = {
  parameters: {
    lineWidth: 385,
    crumbs: [
      { id: null, label: "Weddings" },
      { id: "section-1", label: "Section" },
      { id: "columns-1", label: "Wedding menus" },
    ],
  },
  args: {
    children: (
      <ColumnsTools
        count={3}
        canAdd
        layout="wideMiddle"
        device="desktop"
        outlines
        {...columnsActions}
      />
    ),
  },
};
