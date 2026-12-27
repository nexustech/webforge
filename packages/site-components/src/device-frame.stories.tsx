import type { Meta, StoryObj } from "@storybook/react-vite";
import type { NodeDoc } from "@webforge/model";
import { SiteNodes } from "./stories/site-nodes.js";

const meta = {
  title: "Site components/Frames",
  component: SiteNodes,
} satisfies Meta<typeof SiteNodes>;
export default meta;
type Story = StoryObj<typeof meta>;

const image = (id: string, frame: string, mediaId: string, more: Record<string, unknown> = {}) => ({
  type: "Image",
  props: { id, image: { mediaId }, frame, width: "medium", ...more },
});
const section = (id: string, content: readonly NodeDoc[], more: Record<string, unknown> = {}) => ({
  type: "Section",
  props: { id, contentWidth: "wide", content, ...more },
});
const columns = (id: string, elements: readonly NodeDoc[]): NodeDoc => ({
  type: "Columns",
  props: {
    id,
    columns: elements.map((element, index) => ({
      type: "Column",
      props: { id: `${id}-${index}`, content: [element] },
    })),
  },
});

/** Both frames beside each other, in the theme's own colours and on each Background that differs. */
const both = (id: string, more: Record<string, unknown> = {}) =>
  section(
    id,
    [
      columns(`${id}-c`, [
        image(`${id}-b`, "browser", "screen"),
        image(`${id}-p`, "phone", "phoneScreen"),
      ]),
    ],
    more,
  );

/** An Image in each frame (#1636), in the page's colours and reversed. */
export const Frames: Story = {
  args: { nodes: [both("page"), both("reversed", { colors: "inverse" })] },
};

/** The frames on Backgrounds in Brand and in Neutral, the phone's own colour. */
export const FramesOnBackgrounds: Story = {
  args: {
    nodes: [
      both("brand", { lookBackground: "primary" }),
      both("neutral", { lookBackground: "neutral" }),
    ],
  },
};

/**
 * Images the wrong shape for their frame: a long page's screenshot is cut square, from its top, in
 * a browser window; a wide one in a phone shows the top of its middle; a focal point wins.
 */
export const FramedShapes: Story = {
  args: {
    nodes: [
      section("shapes", [
        columns("shapes-c", [
          image("long", "browser", "longPage", { caption: "A long page, from its top" }),
          image("wide", "phone", "screen", { caption: "A wide screenshot" }),
          image("focal", "phone", "landscape", { caption: "Its focal point" }),
        ]),
      ]),
    ],
  },
};

const hero = (id: string, more: Record<string, unknown>) => ({
  type: "Hero",
  props: {
    id,
    title: "Order from your sofa",
    text: "Pick your bread tonight, collect it tomorrow.",
    buttonLabel: "Try it",
    buttonLink: { kind: "url", href: "https://example.com" },
    ...more,
  },
});

/** A Hero with a browser window and with a phone, beside its text and below it. */
export const HeroFrames: Story = {
  tags: ["wide"],
  args: {
    nodes: [
      hero("hero-browser", { variant: "split", frame: "browser", image: { mediaId: "screen" } }),
      hero("hero-phone", { variant: "split", frame: "phone", image: { mediaId: "phoneScreen" } }),
      hero("hero-centred", {
        variant: "centred",
        contentWidth: "medium",
        frame: "browser",
        image: { mediaId: "longPage" },
      }),
      hero("hero-centred-phone", {
        variant: "centred",
        contentWidth: "medium",
        frame: "phone",
        image: { mediaId: "phoneScreen" },
      }),
    ],
  },
};
