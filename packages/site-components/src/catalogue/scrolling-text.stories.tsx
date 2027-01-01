import type { Meta, StoryObj } from "@storybook/react-vite";
import { SiteNodes } from "../stories/site-nodes.js";
import { siteLibrary } from "./index.js";

const meta = {
  title: "Site components/Scrolling text",
  component: SiteNodes,
} satisfies Meta<typeof SiteNodes>;
export default meta;
type Story = StoryObj<typeof meta>;

const PHRASES = ["Fresh every morning", "Open till late", "Free delivery", "Baked in Leeds"];

/** A band of `phrases`, with `props` over what a new one has. */
const band = (
  id: string,
  props: Readonly<Record<string, unknown>> = {},
  phrases: readonly string[] = PHRASES,
) => ({
  type: "ScrollingText",
  props: {
    ...siteLibrary.components.ScrollingText?.defaults,
    id,
    phrases: phrases.map((text, index) => ({ id: `${id}-${index}`, text })),
    ...props,
  },
});

// Each is drawn standing still, as for a visitor who prefers less motion, and on the canvas.

/** As it starts: a Reversed band with a dot between its phrases. */
export const ScrollingText: Story = { args: { nodes: [band("band")] } };

/** Each symbol, in each of the page's colours. */
export const Symbols: Story = {
  args: {
    nodes: ["dot", "star", "sparkle"].flatMap((symbol) =>
      ["page", "inverse"].map((colors) => band(`${symbol}-${colors}`, { symbol, colors })),
    ),
  },
};

/** On Backgrounds of the person's own: words and symbols in a colour that can be read there. */
export const OnBackgrounds: Story = {
  args: {
    nodes: ["primary", "secondary", "accent", "base-200"].map((background) =>
      band(`on-${background}`, { lookBackground: background, symbol: "star", colors: "page" }),
    ),
  },
};

/** A phrase longer than a phone is wide, and one alone. */
export const LongAndAlone: Story = {
  args: {
    nodes: [
      band("long", {}, [
        "Everything we sell is made by hand in our own workshop by the people you see here",
        "Open till late",
      ]),
      band("alone", { symbol: "sparkle" }, ["Summer sale now on"]),
    ],
  },
};

/** Phrases in Arabic, laid out from the right. */
export const RightToLeft: Story = {
  args: {
    nodes: [band("arabic", {}, ["خبز طازج كل صباح", "مفتوح حتى وقت متأخر"])],
  },
};
