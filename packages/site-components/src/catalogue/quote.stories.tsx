import type { Meta, StoryObj } from "@storybook/react-vite";
import type { NodeDoc } from "@webforge/model";
import { SiteNodes } from "../stories/site-nodes.js";

const meta = {
  title: "Site components/Quote",
  component: SiteNodes,
} satisfies Meta<typeof SiteNodes>;
export default meta;
type Story = StoryObj<typeof meta>;
type Props = Readonly<Record<string, unknown>>;

const SAID = {
  quote:
    "<p>They came out on a Sunday when nobody else would, and had the boiler going again within the hour.</p>",
  name: "Priya Shah",
  source: "Owner, Costa Florists",
};
const SHORT = { ...SAID, quote: "<p>Friendly, quick and good value.</p>" };

const quote = (id: string, props: Props = {}): NodeDoc => ({
  type: "Quote",
  props: { ...SAID, ...props, id },
});
/** Both styles, one under the other. */
const both = (id: string, props: Props = {}) => [
  quote(`${id}-line`, props),
  quote(`${id}-mark`, { ...props, style: "mark" }),
];
const section = (id: string, content: readonly NodeDoc[], props: Props = {}): NodeDoc => ({
  type: "Section",
  props: { id, contentWidth: "medium", ...props, content },
});

/** A line at the side, and a large quotation mark; then with a name alone, and neither. */
export const Styles: Story = {
  args: {
    nodes: [
      section("page", [
        ...both("page"),
        quote("name-only", { ...SHORT, source: "" }),
        quote("alone", { ...SHORT, name: "", source: "" }),
      ]),
    ],
  },
};

/** On what a section can be: a darker surface, reversed, a Background, and an image's overlay. */
export const OnBackgrounds: Story = {
  args: {
    nodes: [
      section("surface", both("surface", SHORT), { lookBackground: "base-200" }),
      section("reversed", both("reversed", SHORT), { colors: "inverse" }),
      section("brand", both("brand", SHORT), { lookBackground: "primary" }),
      section("image", both("image", SHORT), {
        backgroundImage: { mediaId: "landscape" },
        overlay: "70",
        overlayColor: "neutral",
      }),
      // Its own, its border apart from the line.
      section(
        "own",
        both("own", {
          ...SHORT,
          lookBackground: "accent",
          lookPadding: "m",
          lookBorder: "thin",
          lookBorderColor: "neutral",
        }),
      ),
    ],
  },
};

/** In the middle and on the right, the line beside the words of a short one and a long one. */
export const Aligned: Story = {
  args: {
    nodes: [
      section(
        "aligned",
        ["centre", "right"].flatMap((lookAlign) => [
          quote(`${lookAlign}-short`, { ...SHORT, lookAlign }),
          quote(`${lookAlign}-long`, { lookAlign }),
          quote(`${lookAlign}-mark`, { ...SHORT, lookAlign, style: "mark" }),
        ]),
      ),
    ],
  },
};

/** Right to left: the line is on the right. */
export const RightToLeft: Story = {
  args: { dir: "rtl", nodes: [section("rtl", both("rtl"))] },
};

/** In three narrow columns, one with a word longer than its column. */
export const InColumns: Story = {
  args: {
    nodes: [
      section(
        "columns",
        [
          {
            type: "Columns",
            props: {
              id: "three",
              columns: [
                quote("first"),
                quote("second", { style: "mark" }),
                quote("third", { quote: "<p>Donaudampfschifffahrtsgesellschaftskapitän.</p>" }),
              ].map((each, index) => ({
                type: "Column",
                props: { id: `column-${index}`, content: [each] },
              })),
            },
          },
        ],
        { contentWidth: "wide" },
      ),
    ],
  },
};

/** Quotations in a Text, as an imported post has them (#3143): one, a list in one, one in another. */
export const QuotationsInAText: Story = {
  args: {
    nodes: [
      section("text", [
        {
          type: "Text",
          props: {
            id: "post",
            text:
              `<p>Before it.</p><blockquote>${SAID.quote}<p>Said by a customer.</p></blockquote><p>Between them.</p>` +
              "<blockquote><p>To bring:</p><ul><li><p>Flour</p></li><li><p>A bowl</p></li></ul></blockquote>" +
              "<blockquote><p>One in another:</p><blockquote><p>The inner one.</p></blockquote></blockquote>",
          },
        },
      ]),
      section(
        "text-on-brand",
        [
          {
            type: "Text",
            props: { id: "on-brand", text: `<blockquote>${SHORT.quote}</blockquote>` },
          },
        ],
        { lookBackground: "primary" },
      ),
    ],
  },
};
