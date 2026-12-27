import type { Meta, StoryObj } from "@storybook/react-vite";
import type { NodeDoc } from "@webforge/model";
import { siteLibrary } from "./catalogue/index.js";
import { SiteNodes } from "./stories/site-nodes.js";

// Text in a box over a picture with a Neutral overlay (#2965): the title and introduction in the
// overlay's text colour, the text in each box in the page's.

const meta = {
  title: "Site components/Text in a box over a picture",
  component: SiteNodes,
} satisfies Meta<typeof SiteNodes>;
export default meta;
type Story = StoryObj<typeof meta>;

/** `type` as it's placed, with `props`. */
const node = (type: string, props: Readonly<Record<string, unknown>>): NodeDoc => ({
  type,
  props: { ...siteLibrary.components[type]?.defaults, ...props, id: `box-text-${type}` },
});

/** A section of `type` over the picture, under Neutral. */
const over = (type: string, props: Readonly<Record<string, unknown>> = {}): NodeDoc =>
  node(type, {
    backgroundImage: { mediaId: "photo" },
    overlay: "60",
    overlayColor: "neutral",
    ...props,
  });

/** Questions that open. */
export const Questions: Story = { args: { nodes: [over("Faq")] } };

/** Cards: Features', then Stats' in reversed colours. */
export const Cards: Story = {
  args: {
    nodes: [
      over("Features", { variant: "cards" }),
      over("Stats", { variant: "cards", colors: "inverse" }),
    ],
  },
};

/** A recommended plan, which is filled, between two that show the picture. */
export const RecommendedPlan: Story = { args: { nodes: [over("Pricing", { variant: "cards" })] } };

/** A form's fields, a choice from a list among them. */
export const FormFields: Story = {
  args: {
    nodes: [
      over("Section", {
        contentWidth: "medium",
        content: [
          node("Form", {
            fields: [
              ["text", "Name"],
              ["select", "Cake"],
              ["message", "Message on the cake"],
            ].map(([kind, label]) => ({
              type: "FormField",
              props: {
                id: `box-text-${kind}`,
                kind,
                label,
                options: [{ id: "lemon", label: "Lemon drizzle" }],
              },
            })),
          }),
        ],
      }),
    ],
  },
};

/** An Accordion in the main colour on a phone only: there in its items too, the page's elsewhere. */
export const ColourOnAPhone: Story = {
  args: {
    nodes: [
      over("Section", {
        content: [
          node("Accordion", {
            lookColor: { $responsive: { mobile: "primary", desktop: "default" } },
          }),
        ],
      }),
    ],
  },
};
