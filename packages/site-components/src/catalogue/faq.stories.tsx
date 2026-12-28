import type { Meta, StoryObj } from "@storybook/react-vite";
import type { NodeDoc } from "@webforge/model";
import { SiteNodes } from "../stories/site-nodes.js";

const meta = {
  title: "Site components/FAQ",
  component: SiteNodes,
} satisfies Meta<typeof SiteNodes>;
export default meta;
type Story = StoryObj<typeof meta>;

/** One of its questions takes two lines, so an icon or a number beside it is seen to stay put. */
const QUESTIONS = [
  ["Are you open on Sundays?", "Yes, 8 to 2."],
  [
    "Do you bake gluten-free bread, and can I be sure nothing else has touched it on the way to my table at home?",
    "Every Friday, in a kitchen of its own.",
  ],
  ["Can I order a birthday cake?", "Yes: give us three days and we'll write any name."],
] as const;

const faq = (
  id: string,
  title: string,
  props: Readonly<Record<string, unknown>> = {},
): NodeDoc => ({
  type: "Faq",
  props: {
    id,
    title,
    openFirst: "first",
    items: QUESTIONS.map(([question, answer], index) => ({
      type: "FaqItem",
      props: { id: `${id}-${index}`, question, answer: `<p>${answer}</p>` },
    })),
    ...props,
  },
});

/** Its text under the title, and its button with a line over it. */
const AROUND = {
  showText: true,
  text: "<p>What people ask us most, before they come to the shop.</p>",
  buttonLine: "Still have a question?",
  buttonLabel: "Get in touch",
  buttonLink: { kind: "url", href: "https://example.com" },
};

/** The first question open, with each icon on each side (#1542). */
export const FaqIcons: Story = {
  args: {
    nodes: [
      faq("arrow-before", "Arrow before", { iconSide: "before" }),
      faq("plus-after", "Plus after", { icon: "plus" }),
      faq("plus-before", "Plus before", { icon: "plus", iconSide: "before" }),
    ],
  },
};

/** Lines between the questions, in each layout (#1606). */
export const FaqLines: Story = {
  args: {
    nodes: [
      faq("lines", "Questions that open", { questionStyle: "lines" }),
      faq("lines-before", "Icon before", {
        questionStyle: "lines",
        icon: "plus",
        iconSide: "before",
      }),
      faq("lines-columns", "Two columns", {
        questionStyle: "lines",
        variant: "columns",
        contentWidth: "wide",
      }),
      faq("lines-open", "All answers shown", { questionStyle: "lines", variant: "open" }),
    ],
  },
};

/** Numbered questions, in boxes and between lines, to open and open already (#1610). */
export const FaqNumbered: Story = {
  args: {
    nodes: [
      faq("numbered", "Boxes", { numbered: true }),
      faq("numbered-before", "Icon before", {
        numbered: true,
        questionStyle: "lines",
        iconSide: "before",
      }),
      faq("numbered-open", "All answers shown", { numbered: true, variant: "open" }),
    ],
  },
};

/** The title, its text and its button beside the questions on a wide screen (#1607 to #1609). */
export const FaqTitleBeside: Story = {
  tags: ["wide"],
  args: {
    nodes: [
      faq("beside", "Questions", {
        ...AROUND,
        titlePlace: "beside",
        contentWidth: "wide",
        questionStyle: "lines",
        icon: "plus",
      }),
    ],
  },
};

/** The text under the title and the button under the questions (#1608, #1609). */
export const FaqTextAndButton: Story = { args: { nodes: [faq("around", "Questions", AROUND)] } };

/** Everything on reversed colours, on a Background of the section's own and over an image. */
export const FaqOnColours: Story = {
  args: {
    nodes: [
      { colors: "inverse" },
      // Without its button, which is the Background's own colour until #3015.
      { lookBackground: "primary", buttonLabel: "" },
      { lookBackground: "base-300" },
      { backgroundImage: { mediaId: "photo" } },
    ].map((ground, index) =>
      faq(`ground-${index}`, "Questions", {
        ...AROUND,
        ...ground,
        questionStyle: "lines",
        icon: "plus",
        numbered: true,
      }),
    ),
  },
};
