import type { Meta, StoryObj } from "@storybook/react-vite";
import type { NodeDoc } from "@webforge/model";
import { siteLibrary } from "./catalogue/index.js";
import { seeThroughBands, seeThroughSections } from "./stories/see-through.js";
import { SiteNodes } from "./stories/site-nodes.js";

// Text on a Background someone chose (#2974): in the colour the theme pairs with it, or one that
// reads on a shade, another colour or a gradient, its links with
// it, and the text in the boxes on it in the page's.

const meta = {
  title: "Site components/Text on a chosen Background",
  component: SiteNodes,
} satisfies Meta<typeof SiteNodes>;
export default meta;
type Story = StoryObj<typeof meta>;

/** `type` as it's placed, with `props`. */
const node = (type: string, id: string, props: Readonly<Record<string, unknown>>): NodeDoc => ({
  type,
  props: { ...siteLibrary.components[type]?.defaults, ...props, id: `on-${id}` },
});

const GROUNDS = ["primary", "secondary", "accent", "neutral", "base-200"] as const;

const LINKED = '<p>Baked before seven, every day. <a href="#">See what is in the oven</a>.</p>';

/** An element on each kind of Background. */
const elements = (colors: "page" | "inverse"): NodeDoc =>
  node("Section", `elements-${colors}`, {
    colors,
    content: GROUNDS.map((lookBackground) =>
      node("Text", `text-${lookBackground}-${colors}`, {
        text: LINKED,
        lookBackground,
        lookPadding: "m",
      }),
    ),
  });

/** Text on each colour, on the page and in reversed colours. */
export const Elements: Story = { args: { nodes: [elements("page"), elements("inverse")] } };

/** Those the theme pairs no text colour with: shades, another colour, and a gradient. */
const UNPAIRED = {
  pale: { lookBackground: "primary-200" },
  dark: { lookBackground: "accent-800" },
  other: { lookBackground: "[#1f6feb]" },
  gradient: { lookGradientDirection: "toRight" },
} as const;

/** Text on a shade, another colour and a gradient, on the page and in reversed colours. */
export const ShadesAndGradients: Story = {
  args: {
    nodes: [
      ...(["page", "inverse"] as const).map((colors) =>
        node("Section", `unpaired-${colors}`, {
          colors,
          content: Object.entries(UNPAIRED).map(([name, look]) =>
            node("Text", `${name}-${colors}`, { text: LINKED, lookPadding: "m", ...look }),
          ),
        }),
      ),
      // A pale one in a section on the main colour, and boxes on a gradient.
      node("Section", "in-band", {
        lookBackground: "primary",
        content: [
          node("Text", "pale-in-band", { text: LINKED, lookPadding: "m", ...UNPAIRED.pale }),
        ],
      }),
      node("Faq", "faq-gradient", UNPAIRED.gradient),
    ],
  },
};

/**
 * What draws in a colour of its own on the page: a required mark and a tick box. A Tabs' labels and
 * a Carousel's arrows are made by the site's script, so no story draws them: the export's walk
 * reads them (`e2e/export/box-text.spec.ts`).
 */
const OWN_COLOURS = [
  node("Tabs", "tabs", {}),
  node("Form", "form", {
    fields: [
      ["text", "Name"],
      ["checkbox", "Send me the news"],
    ].map(([kind, label]) => ({
      type: "FormField",
      props: { id: `on-${kind}`, kind, label, required: true },
    })),
  }),
  node("Carousel", "carousel", {}),
];

/** Sections on the main colour: a list of questions, then what draws in a colour of its own. */
export const Sections: Story = {
  args: {
    nodes: [
      node("Faq", "faq", { lookBackground: "primary" }),
      node("Section", "band", {
        lookBackground: "primary",
        content: [
          node("Heading", "heading", { text: "Order a cake" }),
          node("Text", "text", { text: LINKED }),
          ...OWN_COLOURS,
        ],
      }),
    ],
  },
};

/** What was Brand whatever it sat on (#2979): buttons of each look, and a List's icon. */
const buttonsAndMarks = (id: string): NodeDoc[] => [
  node("List", `list-${id}`, {
    icon: "check",
    items: ["Fresh every morning", "Baked here"].map((text, at) => ({
      type: "ListItem",
      props: { id: `on-item-${at}-${id}`, text },
    })),
  }),
  ...(
    [
      ["theme", "theme"],
      ["outline", "outline"],
      ["filled", "primary"],
    ] as const
  ).map(([name, style]) =>
    node("Button", `button-${name}-${id}`, {
      label: `Book now (${name})`,
      link: { kind: "url", href: "https://example.com/" },
      style,
    }),
  ),
];

/** Buttons and marks on each colour, on the page and in reversed colours. */
export const ButtonsAndMarks: Story = {
  args: {
    nodes: (["page", "inverse"] as const).flatMap((colors) =>
      GROUNDS.map((lookBackground) =>
        node("Section", `marks-${lookBackground}-${colors}`, {
          colors,
          lookBackground,
          content: buttonsAndMarks(`${lookBackground}-${colors}`),
        }),
      ),
    ),
  },
};

/** The two filled buttons side by side, on `look`. */
const filledOn = (name: string, look: object, colors: "page" | "inverse"): NodeDoc =>
  node("Section", `filled-${name}-${colors}`, {
    colors,
    padding: "s",
    ...look,
    content: [
      node("Columns", `filled-row-${name}-${colors}`, {
        columns: (["primary", "secondary"] as const).map((style) => ({
          type: "Column",
          props: {
            id: `on-filled-column-${style}-${name}-${colors}`,
            content: [
              node("Button", `filled-${style}-${name}-${colors}`, {
                label: style === "primary" ? "Filled" : "Second colour",
                link: { kind: "url", href: "https://example.com/" },
                style,
              }),
            ],
          },
        })),
      }),
    ],
  });

/** A filled button has an edge where its colour is the Background's, or close to it (#3015). */
export const FilledButtons: Story = {
  args: {
    nodes: (["page", "inverse"] as const).flatMap((colors) =>
      Object.entries({
        page: {},
        brand: { lookBackground: "primary" },
        near: { lookBackground: "primary-600" },
        accent: { lookBackground: "secondary" },
        neutral: { lookBackground: "neutral" },
        gradient: { lookGradientDirection: "toRight" },
      }).map(([name, look]) => filledOn(name, look, colors)),
    ),
  },
};

/** Icons side by side: a new one, one stored in Brand, and new ones on a chip of their own. */
const icons = (id: string): NodeDoc =>
  node("Columns", `icons-${id}`, {
    columns: Object.entries({
      new: {},
      brand: { color: "primary" },
      surface: { lookBackground: "base-200", lookPadding: "s" },
      main: { lookBackground: "primary", lookPadding: "s" },
    }).map(([name, props]) => ({
      type: "Column",
      props: {
        id: `on-column-${name}-${id}`,
        content: [
          node("Icon", `icon-${name}-${id}`, { icon: "croissant", size: "large", ...props }),
        ],
      },
    })),
  });

/** A new Icon (#3009) is Brand on the page's surfaces and in the text's colour elsewhere. */
export const Icons: Story = {
  args: {
    nodes: (["page", "inverse"] as const).flatMap((colors) => [
      node("Section", `icons-plain-${colors}`, { colors, content: [icons(`plain-${colors}`)] }),
      ...GROUNDS.map((lookBackground) =>
        node("Section", `icons-on-${lookBackground}-${colors}`, {
          colors,
          lookBackground,
          content: [icons(`${lookBackground}-${colors}`)],
        }),
      ),
    ]),
  },
};

/** The same over a picture with a Neutral overlay, whose text colour they take. */
export const OverAPicture: Story = {
  args: {
    nodes: [
      node("Section", "picture", {
        backgroundImage: { mediaId: "photo" },
        overlay: "60",
        overlayColor: "neutral",
        content: OWN_COLOURS,
      }),
    ],
  },
};

/** A Hero's words in the Text colour chosen on it, over its picture under each overlay (#3076). */
export const HeroInAChosenColour: Story = {
  args: {
    nodes: [
      { overlayColor: "neutral", lookColor: "[#ffe08a]" },
      { overlayColor: "neutral", lookColor: "[#ffe08a]", lookTitleColor: "neutral-content" },
      { overlayColor: "base", overlay: "80", lookColor: "primary" },
    ].map((look, at) =>
      node("Hero", `hero-chosen-${at}`, {
        variant: "background",
        image: { mediaId: "photo" },
        title: "Fresh bread every day",
        text: "Baked before seven, and gone by noon.",
        buttonLabel: "See the menu",
        buttonLink: { kind: "url", href: "https://example.com/" },
        secondButtonLabel: "Book a table",
        secondButtonLink: { kind: "url", href: "https://example.com/" },
        buttonNote: "No booking needed",
        ...look,
      }),
    ),
  },
};

/** What wins over it: a Text colour of the element's, and one of its section's. */
export const ChosenTextColour: Story = {
  args: {
    nodes: [
      node("Section", "chosen", {
        content: [
          node("Text", "chosen-text", {
            text: LINKED,
            lookBackground: "primary",
            lookColor: "secondary-content",
            lookPadding: "m",
          }),
        ],
      }),
      node("Section", "chosen-round", {
        lookColor: "accent",
        content: [
          node("Text", "chosen-round-text", {
            text: LINKED,
            lookBackground: "base-200",
            lookPadding: "m",
          }),
        ],
      }),
    ],
  },
};

/**
 * Text, marks and buttons on see-through Backgrounds (#3017), in a colour that reads on what's seen
 * there: a section's, over the page.
 */
export const SeeThrough: Story = { args: { nodes: seeThroughSections(node, "page") } };

/** The same in Reversed sections, where the page shows through in its own colours. */
export const SeeThroughReversed: Story = { args: { nodes: seeThroughSections(node, "inverse") } };

/** A banner, an Announcement bar and a Hero with no picture, and an element's over its section's. */
export const SeeThroughBands: Story = { args: { nodes: seeThroughBands(node) } };
