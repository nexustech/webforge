import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";
import type { Layer } from "../editor/layers.js";
import { canvasPointerForTest } from "../testing/fixtures.js";
import { LayersPanel, type LayersPanelActions } from "./LayersPanel.js";

const layer = (id: string, kind: string, extra: Partial<Layer> = {}): Layer => ({
  id,
  kind,
  name: undefined,
  hidden: false,
  children: [],
  ...extra,
});

const noop = () => undefined;
const actions: LayersPanelActions = {
  select: noop,
  toggle: noop,
  selectMany: noop,
  rename: noop,
  setShown: noop,
  move: noop,
  moveUp: noop,
  moveDown: noop,
  duplicate: noop,
  remove: noop,
};

const meta = {
  title: "Panels/Layers",
  component: LayersPanel,
  args: {
    layers: [
      layer("hero", "Section", {
        children: [
          layer("h1", "Heading"),
          layer("t1", "Text", { name: "Opening times" }),
          layer("old", "Text", { hidden: true }),
          layer("banner", "Image", { editorHidden: true }),
        ],
      }),
      layer("faq", "FAQ", { children: [layer("q1", "Question"), layer("q2", "Question")] }),
    ],
    selectedId: "t1",
    actions,
    canvas: canvasPointerForTest(),
  },
  // In a panel-sized frame, as in the left column.
  render: (args) => (
    <div className="h-72 w-60 border border-border-strong bg-panel">
      <LayersPanel {...args} />
    </div>
  ),
} satisfies Meta<typeof LayersPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Sections and their elements: a named layer selected, one not published struck through, one
 * hidden while editing in italics (UX-23).
 */
export const Default: Story = {};

/** Renaming a layer in place (F2 or a double-click). */
export const Renaming: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.dblClick(within(canvasElement).getAllByRole("treeitem")[1] as HTMLElement);
  },
};

/** Linked copies of a shared section, marked, one with a name of its own, selected (F-ED-23). */
export const LinkedCopies: Story = {
  args: {
    layers: [
      layer("hero", "Section", { children: [layer("h1", "Heading")] }),
      layer("c1~s", "Section", { name: "Opening hours", sharedSection: "Opening hours" }),
      layer("c2~s", "Section", { name: "Weekend hours", sharedSection: "Opening hours" }),
    ],
    selectedId: "c1~s",
  },
};

/**
 * The shared Header first and Footer last (#673), marked as on every page; the Footer hidden on
 * this page, dimmed as other hidden layers are.
 */
export const HeaderAndFooter: Story = {
  args: {
    layers: [
      layer("header", "Header", { region: "header" }),
      layer("hero", "Section", { children: [layer("h1", "Heading"), layer("t1", "Text")] }),
      layer("footer", "Footer", { region: "footer", hidden: true }),
    ],
    selectedId: "header",
  },
};

/**
 * A Features section not published (#1512): its row has the crossed eye, and the features inside
 * it are dimmed, not each crossed out, as they aren't on the website either way.
 */
export const NotPublished: Story = {
  args: {
    layers: [
      layer("features", "Features", {
        hidden: true,
        children: [
          layer("f1", "Feature", { name: "Fresh bread" }),
          layer("f2", "Feature"),
          layer("f3", "Feature"),
        ],
      }),
      layer("faq", "FAQ", {
        children: [layer("q1", "Question"), layer("q2", "Question", { hidden: true })],
      }),
    ],
    selectedId: "q1",
  },
};

/** A page with no sections yet. */
export const Empty: Story = { args: { layers: [], selectedId: null } };
