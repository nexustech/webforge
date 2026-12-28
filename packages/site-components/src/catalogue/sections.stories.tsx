import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";
import { SiteNodes } from "../stories/site-nodes.js";

const meta = {
  title: "Site components/Sections",
  component: SiteNodes,
} satisfies Meta<typeof SiteNodes>;
export default meta;
type Story = StoryObj<typeof meta>;

const hero = (alignment: string, props: Record<string, unknown> = {}) => ({
  type: "Hero",
  props: {
    id: `hero-${alignment}`,
    title: "Baked fresh every morning",
    text: "Sourdough, cakes and pastries from our oven to your table.",
    buttonLabel: "See the menu",
    buttonLink: { kind: "url", href: "https://example.com" },
    alignment,
    image: { mediaId: "photo" },
    ...props,
  },
});

/** The Hero, centred, with its image. */
export const Hero: Story = { args: { nodes: [hero("centre")] } };

/** The Hero aligned to the left. */
export const HeroLeft: Story = { args: { nodes: [hero("left")] } };

/** The Hero centred, its image below the text (2.6). */
export const HeroCentred: Story = {
  args: { nodes: [hero("centre", { variant: "centred", contentWidth: "medium" })] },
};

/** The Hero's text over its image, which fills the section (2.6). */
export const HeroBackground: Story = {
  tags: ["wide"],
  args: { nodes: [hero("left", { variant: "background" })] },
};

/** The Hero's overlay at each step over its picture, from None to Very strong (HH-3). */
const overlaySteps = (overlayColor: string) =>
  ["0", "20", "40", "60", "70", "80"].map((overlay) =>
    hero("left", {
      id: `hero-${overlayColor}-${overlay}`,
      variant: "background",
      overlay,
      overlayColor,
    }),
  );

/**
 * The Hero's text over its picture at each Overlay step in the theme's Neutral colour, 70% among
 * them: what every Hero saved before HH-3 keeps (format 21).
 */
export const HeroOverlayNeutral: Story = { args: { nodes: overlaySteps("neutral") } };

/** The same in the page's own colour, the text in the page's text colour (HH-3). */
export const HeroOverlayPage: Story = { args: { nodes: overlaySteps("base") } };

/**
 * The Hero's text at the bottom of its picture (HH-6), centred and on the left, so the picture's
 * subject stays in view above it.
 */
export const HeroTextBottom: Story = {
  args: {
    nodes: ["centre", "left"].map((alignment) =>
      hero(alignment, { variant: "background", textPlace: "bottom" }),
    ),
  },
};

/**
 * The Hero's title and text in `variant` at each Text width (#1631), Narrow above Wide, at the
 * Content width Wide: Narrow a reading width, Wide as wide as the content width (in Centred, as
 * wide as the picture).
 */
const textWidths = (variant: string) =>
  ["narrow", "wide"].map((textWidth) =>
    hero("centre", {
      id: `hero-${variant}-${textWidth}`,
      variant,
      textWidth,
      contentWidth: "wide",
      text: "Sourdough, cakes and pastries from our oven to your table, baked fresh before the doors open every morning, with coffee from the roaster down the road.",
    }),
  );

/** Text width in Centred, image below (#1631): Narrow, then Wide, as wide as the picture. */
export const HeroTextWidthCentred: Story = { args: { nodes: textWidths("centred") } };

/** Text width in Image behind the text (#1631): Narrow, then Wide. */
export const HeroTextWidthBackground: Story = { args: { nodes: textWidths("background") } };

/**
 * Left behind its picture (#1658): the title and text at the left edge of the Hero's content width,
 * Narrow at Content width Wide, then Wide at Full, the widest it goes.
 */
export const HeroLeftBehindPicture: Story = {
  tags: ["wide"],
  args: {
    nodes: [
      { textWidth: "narrow", contentWidth: "wide" },
      { textWidth: "wide", contentWidth: "full" },
    ].map(({ textWidth, contentWidth }) =>
      hero("left", {
        id: `hero-left-background-${textWidth}`,
        variant: "background",
        textWidth,
        contentWidth,
        text: "Sourdough, cakes and pastries from our oven to your table, baked fresh before the doors open every morning, with coffee from the roaster down the road.",
      }),
    ),
  },
};

/** Text width in Text only (#1631): Narrow, then Wide. */
export const HeroTextWidthMinimal: Story = { args: { nodes: textWidths("minimal") } };

/** A second button, outlined, beside the first (HH-5). */
const twoButtons = {
  secondButtonLabel: "Book a table",
  secondButtonLink: { kind: "url", href: "https://example.com/book" },
};

/**
 * Two buttons in each of the Hero's layouts (HH-5): the second outlined beside the first, wrapping
 * under it on a phone, in the text's colour on the picture.
 */
export const HeroTwoButtons: Story = {
  args: {
    nodes: [
      hero("left", { id: "hero-two-split", ...twoButtons }),
      hero("centre", {
        id: "hero-two-centred",
        variant: "centred",
        contentWidth: "medium",
        ...twoButtons,
      }),
      hero("left", { id: "hero-two-background", variant: "background", ...twoButtons }),
      hero("centre", {
        id: "hero-two-background-page",
        variant: "background",
        overlayColor: "base",
        ...twoButtons,
      }),
      hero("centre", {
        id: "hero-two-minimal",
        variant: "minimal",
        contentWidth: "narrow",
        ...twoButtons,
      }),
    ],
  },
};

/** The Hero in each layout at a `height` (HH-4), its text at the bottom of its picture (HH-6). */
const heights = (height: string) => [
  hero("left", {
    id: `hero-${height}-background`,
    variant: "background",
    height,
    textPlace: "bottom",
  }),
  hero("left", { id: `hero-${height}-split`, height }),
  hero("centre", {
    id: `hero-${height}-centred`,
    variant: "centred",
    contentWidth: "medium",
    height,
  }),
  hero("centre", {
    id: `hero-${height}-minimal`,
    variant: "minimal",
    contentWidth: "narrow",
    height,
  }),
];

/** Each layout Tall (HH-4): 70% of the window, never below its own floor, the content centred. */
export const HeroTall: Story = {
  tags: ["wide"],
  args: { nodes: heights("tall") },
};

/**
 * Each layout at Whole screen (HH-4): as tall as the window, here with no Header above it; the
 * picture's with its text at the bottom (HH-6), where it shows most.
 */
export const HeroWholeScreen: Story = {
  tags: ["wide"],
  args: { nodes: heights("screen") },
};

/** A long title in the language with the longest words, for the narrowest half (#1587). */
const LONG_TITLE = "Geschwindigkeitsbegrenzungen für Handwerksbäckereien";

/**
 * The image filling its half (#1587): as tall as its content, on the left and centred, in reversed
 * colours with two buttons, then at Whole screen with a long title. On a phone it's above the text.
 */
export const HeroHalf: Story = {
  tags: ["wide"],
  args: {
    nodes: [
      hero("left", { id: "hero-half", imageFit: "half" }),
      hero("centre", { id: "hero-half-centred", imageFit: "half", contentWidth: "full" }),
      hero("left", {
        id: "hero-half-reversed",
        imageFit: "half",
        colors: "inverse",
        ...twoButtons,
      }),
      hero("left", {
        id: "hero-half-screen",
        imageFit: "half",
        height: "screen",
        title: LONG_TITLE,
      }),
    ],
  },
};

/**
 * The image inset behind the text (#1588), a card with the page's colour round it: in each overlay
 * colour, in reversed colours, and at Whole screen with its text at the bottom.
 */
export const HeroInset: Story = {
  tags: ["wide"],
  args: {
    nodes: [
      hero("centre", { id: "hero-inset", variant: "background", imageFit: "inset" }),
      hero("left", {
        id: "hero-inset-page",
        variant: "background",
        imageFit: "inset",
        overlayColor: "base",
        ...twoButtons,
      }),
      hero("left", {
        id: "hero-inset-reversed",
        variant: "background",
        imageFit: "inset",
        colors: "inverse",
      }),
      hero("left", {
        id: "hero-inset-screen",
        variant: "background",
        imageFit: "inset",
        height: "screen",
        textPlace: "bottom",
        title: LONG_TITLE,
      }),
    ],
  },
};

/** A line above the title and a note under the buttons (#1585, #1586). */
const lines = { eyebrow: "Family bakery since 1982", buttonNote: "We reply within a day." };

/** The small lines in each of the Hero's layouts, on the page, reversed and over its image. */
export const HeroSmallLines: Story = {
  args: {
    nodes: [
      hero("left", { id: "hero-lines-split", ...lines, ...twoButtons }),
      hero("centre", {
        id: "hero-lines-centred",
        variant: "minimal",
        colors: "inverse",
        ...lines,
      }),
      hero("left", { id: "hero-lines-background", variant: "background", ...lines }),
      hero("centre", {
        id: "hero-lines-inset",
        variant: "background",
        imageFit: "inset",
        overlayColor: "base",
        ...lines,
      }),
    ],
  },
};

const signUp = {
  under: "signup",
  action: "https://example.com/join",
  consent: "One email a month. Unsubscribe at any time.",
};
/** Types an address in every sign-up, so the screenshots show it on its box. */
const typeAddresses: NonNullable<Story["play"]> = async ({ canvasElement }) => {
  for (const box of within(canvasElement).getAllByRole("textbox", { name: /Email/ })) {
    await userEvent.type(box, "sam@example.com");
  }
  // Out of the last box, whose caret would blink.
  await userEvent.tab();
};

/** An email sign-up in place of the buttons (#1637): beside the image, filled, centred, text only. */
export const HeroSignUp: Story = {
  args: {
    nodes: [
      hero("left", { id: "hero-signup-split", ...signUp }),
      hero("left", { id: "hero-signup-half", imageFit: "half", askName: true, ...signUp }),
      hero("centre", { id: "hero-signup-minimal", variant: "minimal", ...signUp }),
      // Its button hasn't room beside the boxes: it's centred under them, as the words are.
      hero("centre", {
        id: "hero-signup-wrapped",
        variant: "minimal",
        ...signUp,
        askName: true,
        signUpLabel: "Join the waiting list for spring",
      }),
      hero("left", {
        id: "hero-signup-wide",
        variant: "minimal",
        textWidth: "wide",
        colors: "inverse",
        ...signUp,
      }),
    ],
  },
};

/**
 * The sign-up over its image (#1637), an address typed in it, in each overlay colour, then on an
 * inset image: the labels are in the overlay's text colour, what's typed in the page's.
 */
export const HeroSignUpOverImage: Story = {
  args: {
    nodes: [
      hero("centre", { id: "hero-signup-neutral", variant: "background", ...signUp }),
      hero("left", {
        id: "hero-signup-page",
        variant: "background",
        overlayColor: "base",
        ...signUp,
      }),
      hero("left", {
        id: "hero-signup-inset",
        variant: "background",
        imageFit: "inset",
        askName: true,
        ...signUp,
      }),
    ],
  },
  play: typeAddresses,
};

/** The Hero with text only (2.6). */
export const HeroMinimal: Story = {
  args: { nodes: [hero("centre", { variant: "minimal", contentWidth: "narrow" })] },
};

/** A Text section: a title and formatted text (2.6). */
export const Text: Story = {
  args: {
    nodes: [
      {
        type: "TextSection",
        props: {
          id: "story",
          title: "Our story",
          text: '<p>Rosa opened the bakery in 1998 with one oven and a sourdough starter from her grandmother.</p><p>Today we bake every morning from 4am, and <a href="https://example.com">sell at the market</a> on Saturdays.</p>',
        },
      },
    ],
  },
};

/** A Text section over a background image, under a strong layer of the page background (2.26). */
export const TextBackground: Story = {
  tags: ["wide"],
  args: {
    nodes: [
      {
        type: "TextSection",
        props: {
          id: "story-background",
          title: "Our story",
          text: "<p>Rosa opened the bakery in 1998 with one oven and a sourdough starter from her grandmother.</p>",
          backgroundImage: { mediaId: "photo" },
          overlay: "60",
        },
      },
    ],
  },
};

/** A Call to action over a background image, under the theme's neutral colour, very strong (2.26). */
export const CallToActionBackground: Story = {
  tags: ["wide"],
  args: {
    nodes: [
      {
        type: "CallToAction",
        props: {
          id: "cta-background",
          title: "Order a cake",
          text: "Tell us what you'd like two days ahead, and we'll have it ready.",
          buttonLabel: "Get in touch",
          buttonLink: { kind: "url", href: "https://example.com" },
          backgroundImage: { mediaId: "photo" },
          overlay: "80",
          overlayColor: "neutral",
        },
      },
    ],
  },
};

const textImage = (variant: string) => ({
  type: "TextImage",
  props: {
    id: `text-image-${variant}`,
    title: "What we bake",
    text: "<p>Sourdough, rye and seeded loaves; cakes to order with two days' notice.</p>",
    image: { mediaId: "photo", alt: "Loaves cooling on a rack" },
    variant,
  },
});

/** Text + Image, the image on the right (2.6). */
export const TextImageRight: Story = { args: { nodes: [textImage("imageRight")] } };

/** Text + Image, the image on the left (2.6). */
export const TextImageLeft: Story = { args: { nodes: [textImage("imageLeft")] } };

/**
 * Features, a Gallery and Text and image at Content width Full (#2638): on a wide screen their
 * columns are as wide and as far apart as they get.
 */
export const GridsAtFull: Story = {
  tags: ["wide"],
  args: {
    nodes: [
      {
        type: "Features",
        props: {
          id: "features-full",
          title: "Why people come back",
          contentWidth: "full",
          items: [
            ["Baked here", "Every loaf is made in the shop, from four in the morning."],
            ["Local flour", "Milled eight miles away, from wheat grown in the valley."],
            ["Nothing wasted", "What's left at closing time goes to the food bank."],
          ].map(([title, text], index) => ({
            type: "Feature",
            props: { id: `feature-full-${index}`, title, text: `<p>${text}</p>` },
          })),
        },
      },
      {
        type: "Gallery",
        props: {
          id: "gallery-full",
          title: "From the oven",
          contentWidth: "full",
          images: ["landscape", "photo", "portrait", "landscape"].map((mediaId, index) => ({
            type: "GalleryImage",
            props: { id: `gallery-full-${index}`, image: { mediaId } },
          })),
        },
      },
      {
        ...textImage("imageRight"),
        props: { ...textImage("imageRight").props, contentWidth: "full" },
      },
    ],
  },
};

const callToAction = (variant: string, contentWidth?: string, colors?: string) => ({
  type: "CallToAction",
  props: {
    id: `cta-${variant}`,
    ...(contentWidth === undefined ? {} : { contentWidth }),
    ...(colors === undefined ? {} : { colors }),
    title: "Order a cake",
    text: "Tell us what you'd like two days ahead, and we'll have it ready.",
    buttonLabel: "Get in touch",
    buttonLink: { kind: "url", href: "https://example.com" },
    variant,
  },
});

/** A Call to action as a banner in the theme's dark colour (2.6). */
export const CallToActionBanner: Story = { args: { nodes: [callToAction("banner")] } };

/**
 * A banner set to Reversed colours: on the reversed surface, a light band on Dark and a dark one
 * on Light, not in the theme's dark colour (#1257).
 */
export const CallToActionBannerReversed: Story = {
  args: { nodes: [callToAction("banner", undefined, "inverse")] },
};

/** A Call to action with its button beside the text (2.6). */
export const CallToActionSplit: Story = { args: { nodes: [callToAction("split", "wide")] } };

/** A note under a Call to action's button (#1585): the banner, reversed, and beside the text. */
export const CallToActionNote: Story = {
  args: {
    nodes: (
      [
        ["banner", "page"],
        ["banner", "inverse"],
        ["split", "page"],
      ] as const
    ).map(([variant, colors]) => {
      const node = callToAction(variant, "wide", colors);
      const buttonNote = "We reply within a day, and on Saturdays by noon.";
      // Beside the text, words wider than the note's column, which stay on one line.
      const label = variant === "split" ? { buttonLabel: "Book your free consultation" } : {};
      const id = `cta-note-${variant}-${colors}`;
      return { ...node, props: { ...node.props, ...label, id, buttonNote } };
    }),
  },
};

/** An FAQ: each question opens with the keyboard or a click, without JavaScript. */
export const Faq: Story = {
  args: {
    nodes: [
      {
        type: "Section",
        props: {
          id: "section",
          content: [],
        },
      },
      {
        type: "Faq",
        props: {
          id: "faq",
          title: "Questions",
          items: [
            {
              type: "FaqItem",
              props: {
                id: "q1",
                question: "Are you open on Sundays?",
                answer: "<p>Yes, 8 to 2.</p>",
              },
            },
            {
              type: "FaqItem",
              props: {
                id: "q2",
                question: "Do you bake gluten-free?",
                answer: "<p>Every Friday.</p>",
              },
            },
          ],
        },
      },
    ],
  },
};

/** An FAQ of four questions in `variant`. */
const faq = (variant: string, contentWidth?: string): Story => ({
  args: {
    nodes: [
      {
        type: "Faq",
        props: {
          id: `faq-${variant}`,
          title: "Questions",
          variant,
          ...(contentWidth === undefined ? {} : { contentWidth }),
          items: (
            [
              ["Are you open on Sundays?", "Yes, 8 to 2."],
              ["Do you bake gluten-free?", "Every Friday, in a kitchen of its own."],
              ["Can I order a birthday cake?", "Yes: give us three days and we'll write any name."],
              ["Is there parking?", "Two spaces behind the shop, and a car park across the road."],
            ] as const
          ).map(([question, answer], index) => ({
            type: "FaqItem",
            props: { id: `faq-${variant}-${index}`, question, answer: `<p>${answer}</p>` },
          })),
        },
      },
    ],
  },
});

/** An FAQ in two columns of questions that open. */
export const FaqColumns: Story = faq("columns", "wide");

/** An FAQ with every answer shown below its question. */
export const FaqOpen: Story = faq("open");
