import type { Meta, StoryObj } from "@storybook/react-vite";
import { t } from "@webforge/i18n";
import { componentIcon, siteLibrary } from "@webforge/site-components";
import { cutOffIn } from "@webforge/test-utils/cut-off";
import { expect, screen, userEvent, waitFor, within } from "storybook/test";
import type { Layer } from "../editor/layers.js";
import { SIDE_DEFAULT_WIDTH, SIDE_MIN_PX } from "../shell/narrow-window.js";
import { canvasPointerForTest } from "../testing/fixtures.js";
import { LayersPanel, type LayersPanelActions, type LayersPanelProps } from "./LayersPanel.js";

/** The icon of the component named `kind`: the element's, where a section has the same name (Text). */
function iconOf(kind: string): string {
  const named = Object.entries(siteLibrary.components).filter(([, def]) => def.label === kind);
  const [type] = named.find(([, def]) => def.place !== "section") ?? named[0] ?? [];
  if (type === undefined) throw new Error(`No component is called "${kind}": give its icon.`);
  return componentIcon(siteLibrary.components, type);
}

const layer = (id: string, kind: string, extra: Partial<Layer> = {}): Layer => ({
  id,
  kind,
  icon: extra.icon ?? iconOf(kind),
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

/** The panel in a frame as wide as the left column is at `width`. */
function inColumn(width: number | string) {
  return (args: LayersPanelProps) => (
    <div className="h-72 border border-border-strong bg-panel" style={{ width }}>
      <LayersPanel {...args} />
    </div>
  );
}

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
  // In a panel-sized frame, as the left column first draws it.
  render: inColumn(SIDE_DEFAULT_WIDTH),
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

/**
 * Filtered (#2801): the rows a match is in stay open, and their arrows are off; pointing at one says
 * why, under what it does.
 */
export const Filtered: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.type(
      within(canvasElement).getByRole("searchbox", { name: "Filter layers" }),
      "text",
    );
    const arrow = within(canvasElement).getAllByRole("treeitem")[0]?.querySelector("button");
    await userEvent.hover(arrow as HTMLElement);
    await expect(await screen.findByRole("tooltip", {}, { timeout: 5000 })).toHaveTextContent(
      "Layers filtered: clear the filter to open or close them.",
    );
  },
};

/**
 * Everything a row can carry (#1753), at the left column's narrowest: its kind's icon, then what
 * marks it (shared, locked, moving as visitors scroll), its name, its note and its eye. Then a
 * site's own component, and one this version doesn't have.
 */
export const Marks: Story = {
  render: inColumn(SIDE_MIN_PX),
  args: {
    layers: [
      layer("header", "Header", { region: "header" }),
      layer("title", "Post title", { icon: "letter-h", design: "before", locked: true }),
      layer("copy", "Testimonials", {
        name: "Kind words",
        sharedSection: "Kind words",
        animated: true,
        note: "Ask Priya for a newer one",
      }),
      layer("gallery", "Gallery", {
        animated: true,
        children: [layer("p1", "Image", { icon: "file-image", hidden: true })],
      }),
      layer("own", "Opening times strip", { icon: "puzzle" }),
      layer("newer", t("canvas.cantShow.name"), { icon: "square-dashed" }),
    ],
    selectedId: "copy",
  },
};

/** A page with no sections yet. */
export const Empty: Story = { args: { layers: [], selectedId: null } };

/**
 * The left column at its narrowest (#2729): Rename, Expand All and Collapse All are in the
 * toolbar's "…" menu, shown open, and nothing in the toolbar is cut.
 */
export const Narrowest: Story = {
  render: inColumn(SIDE_MIN_PX),
  play: async ({ canvasElement }) => {
    const toolbar = within(canvasElement).getByRole("toolbar", { name: "Layer actions" });
    await waitFor(() => expect(cutOffIn(toolbar)).toEqual([]));
    await userEvent.click(within(toolbar).getByRole("button", { name: "More layer actions" }));
    // Waited for: the menu fades in from opacity 0 (menu-styles.ts), and a story's run doesn't
    // end its animations, so an item found at once may not be visible yet.
    for (const name of ["Rename", "Expand All", "Collapse All"]) {
      const item = await screen.findByRole("menuitem", { name });
      await waitFor(() => expect(item).toBeVisible());
    }
  },
};
