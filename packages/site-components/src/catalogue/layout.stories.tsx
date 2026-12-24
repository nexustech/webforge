import type { Meta, StoryObj } from "@storybook/react-vite";
import { DEFAULT_THEME, type NodeDoc } from "@webforge/model";
import { darkGroundsOf, THEME_PRESETS } from "@webforge/themes";
import { within } from "storybook/test";
import { SiteNodes, SitePage } from "../stories/site-nodes.js";

const meta = {
  title: "Site components/Layout",
  component: SiteNodes,
} satisfies Meta<typeof SiteNodes>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The Header, with `props` over its own: the site's name from Site Settings. */
const header = (props: Record<string, unknown> = {}) => [
  {
    type: "Header",
    props: {
      id: "header",
      siteName: "Rosa's Bakery",
      bindings: { siteName: "general.name" },
      ...props,
    },
  },
];

/** The shared Header: the site's name left and its navigation right, a button among the links. */
export const Header: Story = { tags: ["wide"], args: { nodes: header() } };

/** The Header centred, its navigation under the site's name (2.6). */
export const HeaderCentred: Story = { args: { nodes: header({ variant: "centred" }) } };

/** The Header split, the menu centred, with its own button on the right (2.6, HF-2). */
export const HeaderSplit: Story = {
  args: {
    nodes: header({
      variant: "split",
      button: true,
      buttonLabel: "Call us",
      buttonLink: { kind: "phone", number: "+44 1234 567890" },
    }),
    context: { href: () => "tel:+441234567890" },
  },
};

/** The Header with the logo from Site Settings in place of the site's name (HF-1). */
export const HeaderLogo: Story = {
  args: { nodes: header({ logoPlace: "instead", logoSize: "medium" }), context: { logo: "logo" } },
};

/** The Header centred, the logo large beside the site's name (HF-1). */
export const HeaderLogoBeside: Story = {
  args: {
    nodes: header({ variant: "centred", logoPlace: "beside", logoSize: "large" }),
    context: { logo: "logo" },
  },
};

/** A sticky Header (F-DS-6), as it is before the page scrolls: its shadow comes once it has. */
export const HeaderSticky: Story = {
  args: { nodes: header({ sticky: true, scrollStyle: "shadow" }) },
};

/** A Header that hides on the way down (HH-7), over the top of a page's first section. */
const hidingHeader = [
  ...header({ sticky: true, scrollStyle: "hide" }),
  {
    type: "Section",
    props: {
      id: "section",
      content: [
        { type: "Heading", props: { id: "heading", text: "Fresh every morning", size: "large" } },
      ],
    },
  },
];

/** A Header that hides on the way down the page (HH-7), in view as the page opens. */
export const HeaderHides: Story = { args: { nodes: hidingHeader } };

/** What the story sets on the Header: the package has no DOM types (it renders in Node). */
type Marked = { setAttribute(name: string, value: string): void };

/** The same once the page has scrolled down: slid up out of view, until the visitor scrolls up. */
export const HeaderHidden: Story = {
  args: { nodes: hidingHeader },
  play: async ({ canvasElement }) => {
    // As the "header-hide" behaviour marks it on the way down.
    const header = within(canvasElement).getByRole("banner") as unknown as Marked;
    header.setAttribute("data-hidden", "");
  },
};

/** The shared Footer, its text centred. */
export const Footer: Story = {
  args: {
    nodes: [{ type: "Footer", props: { id: "footer", text: "© Rosa's Bakery, Hightown" } }],
  },
};

/** A Footer column of `content`, with `id`. */
const column = (id: string, content: readonly Record<string, unknown>[]) => ({
  type: "FooterColumn",
  props: { id, content },
});

/** The Footer in columns: its text, and the site's menu as links beside it (2.6, 5.39). */
export const FooterColumns: Story = {
  args: {
    nodes: [
      {
        type: "Footer",
        props: {
          id: "footer",
          text: "© Rosa's Bakery, Hightown",
          variant: "columns",
          columns: [column("links", [{ type: "MenuLinks", props: { id: "menu" } }])],
        },
      },
    ],
  },
};

/** The Footer centred, with columns: its text under them, centred (#1368). */
export const FooterCentredColumns: Story = {
  args: {
    nodes: [
      {
        type: "Footer",
        props: {
          id: "footer",
          text: "© Rosa's Bakery, Hightown",
          variant: "centred",
          columns: [
            column("links", [
              { type: "Heading", props: { id: "links-title", text: "Explore", size: "small" } },
              { type: "MenuLinks", props: { id: "menu" } },
            ]),
            column("about", [
              {
                type: "Text",
                props: { id: "about-text", text: "<p>Fresh bread every morning since 1998.</p>" },
              },
            ]),
          ],
        },
      },
    ],
  },
};

/**
 * The Footer as *Full* starts it (HF-4, 5.39): its text, then the menu's links, the business's
 * contact details, and its social links over a newsletter signup, in columns that stack on phones.
 */
export const FooterFull: Story = {
  tags: ["wide"],
  args: {
    nodes: [
      {
        type: "Footer",
        props: {
          id: "footer",
          text: "© Rosa's Bakery, Hightown",
          variant: "columns",
          columns: [
            column("links", [
              { type: "Heading", props: { id: "links-title", text: "Explore", size: "small" } },
              { type: "MenuLinks", props: { id: "menu" } },
            ]),
            column("contact", [
              {
                type: "ContactDetails",
                props: {
                  id: "contact",
                  title: "Visit us",
                  text: "",
                  showHours: true,
                  showContact: true,
                },
              },
            ]),
            column("follow", [
              { type: "SocialLinks", props: { id: "social" } },
              {
                type: "Newsletter",
                props: {
                  id: "news",
                  title: "Fresh from the oven",
                  text: "<p>News of our seasonal bakes, once a month.</p>",
                  buttonLabel: "Sign up",
                },
              },
            ]),
          ],
        },
      },
    ],
  },
};

/**
 * A logo in a Footer column, Small as the Header's can be (HF-9), over the column's text, beside
 * the menu's links under a title.
 */
export const FooterLogo: Story = {
  args: {
    nodes: [
      {
        type: "Footer",
        props: {
          id: "footer",
          text: "© Rosa's Bakery, Hightown",
          variant: "columns",
          columns: [
            column("brand", [
              {
                type: "Image",
                props: { id: "logo", image: { mediaId: "logo" }, size: "small", alignment: "left" },
              },
              {
                type: "Text",
                props: {
                  id: "about",
                  text: "<p>Bread and cakes, baked on Mill Street since 1998.</p>",
                },
              },
            ]),
            column("links", [
              { type: "Heading", props: { id: "links-title", text: "Explore", size: "small" } },
              { type: "MenuLinks", props: { id: "menu" } },
            ]),
          ],
        },
      },
    ],
  },
};

/**
 * Menu links with a page of the menu left out and another added (HF-8): Book a table, the menu's
 * button, stays in the Header, and Privacy, not in the menu, is in the Footer.
 */
export const FooterMenuLinksChosen: Story = {
  args: {
    nodes: [
      {
        type: "Footer",
        props: {
          id: "footer",
          text: "© Rosa's Bakery, Hightown",
          variant: "columns",
          columns: [
            column("links", [
              { type: "Heading", props: { id: "links-title", text: "Explore", size: "small" } },
              {
                type: "MenuLinks",
                props: { id: "menu", leaveOut: ["book"], add: ["privacy"] },
              },
            ]),
          ],
        },
      },
    ],
  },
};

/**
 * The Footer's bottom line (HF-5): its © line under the columns over a rule, with a Privacy link of
 * its own at the other end.
 */
export const FooterBottomLine: Story = {
  args: {
    nodes: [
      {
        type: "Footer",
        props: {
          id: "footer",
          text: "© Rosa's Bakery, Hightown",
          variant: "columns",
          links: ["privacy"],
          columns: [
            column("links", [
              { type: "Heading", props: { id: "links-title", text: "Explore", size: "small" } },
              { type: "MenuLinks", props: { id: "menu" } },
            ]),
            column("follow", [
              { type: "Heading", props: { id: "follow-title", text: "Follow us", size: "small" } },
              { type: "SocialLinks", props: { id: "social" } },
            ]),
          ],
        },
      },
    ],
  },
};

/**
 * The Header, a section and the Footer at the same content width (HF-10): the Header's name, menu
 * and button, and the Footer's columns and bottom line, line up with the section's content, their
 * backgrounds still across the page.
 */
const alignedAt = (contentWidth: string): Story => ({
  args: {
    nodes: [
      ...header({ contentWidth, button: true, buttonLabel: "Order a cake" }),
      {
        type: "Section",
        props: {
          id: "section",
          contentWidth,
          content: [
            {
              type: "Heading",
              props: { id: "heading", text: "Fresh every morning", size: "medium" },
            },
            {
              type: "Text",
              props: { id: "text", text: "<p>Bread, cakes and pastries, baked in Hightown.</p>" },
            },
          ],
        },
      },
      {
        type: "Footer",
        props: {
          id: "footer",
          text: "© Rosa's Bakery, Hightown",
          variant: "columns",
          contentWidth,
          links: ["privacy"],
          columns: [
            column("links", [
              { type: "Heading", props: { id: "links-title", text: "Explore", size: "small" } },
              { type: "MenuLinks", props: { id: "menu" } },
            ]),
            column("about", [
              {
                type: "Text",
                props: { id: "about-text", text: "<p>Fresh bread every morning since 1998.</p>" },
              },
            ]),
          ],
        },
      },
    ],
  },
});

/** The Header and Footer at Narrow, over a Narrow section (HF-10). */
export const LayoutNarrow: Story = alignedAt("narrow");

/** The Header and Footer at Medium, over a Medium section (HF-10). */
export const LayoutMedium: Story = alignedAt("medium");

/** The Header and Footer at Wide, as every template starts them, over a Wide section (HF-10). */
export const LayoutWide: Story = alignedAt("wide");

/** The Hero with its picture behind the text, as a page opens with it. */
const pictureHero = (props: Record<string, unknown> = {}) => ({
  type: "Hero",
  props: {
    id: "hero",
    variant: "background",
    title: "Baked fresh every morning",
    text: "Sourdough, cakes and pastries from our oven to your table.",
    buttonLabel: "See the menu",
    buttonLink: { kind: "url", href: "https://example.com" },
    alignment: "left",
    image: { mediaId: "photo" },
    ...props,
  },
});

/** A Text section, in the page's colours or reversed (2.4). */
const textSection = (colors: "page" | "inverse") => ({
  type: "TextSection",
  props: {
    id: `text-${colors}`,
    title: "Our story",
    text: "<p>Rosa opened the bakery in 1998 with one oven and a starter from her grandmother.</p>",
    colors,
  },
});

/** A page: `header` over `content`, as the export draws it (HH-1). */
const page = (header: readonly NodeDoc[], content: readonly NodeDoc[]): Story => ({
  args: { nodes: [] },
  render: () => <SitePage header={header} content={content} />,
});

/** The Header with its own band over a Hero's picture, as before HH-1. */
export const HeaderOwnOnPicture: Story = page(header(), [pictureHero()]);

/** The Header on the first section's picture (HH-1), in the Hero's text colour. */
export const HeaderJoinedPicture: Story = page(header({ background: "section" }), [pictureHero()]);

/** Joined and centred (HH-1), staying at the top: see-through until the page scrolls. */
export const HeaderJoinedCentredSticky: Story = page(
  header({ background: "section", variant: "centred", sticky: true, scrollStyle: "shrink" }),
  [pictureHero({ alignment: "centre" })],
);

/** Joined and split at Wide (HH-1, HF-10), with its button, on the picture. */
export const HeaderJoinedSplitWide: Story = {
  ...page(header({ background: "section", variant: "split", contentWidth: "wide", button: true }), [
    pictureHero({ contentWidth: "wide" }),
  ]),
  tags: ["wide"],
};

/**
 * Joined and split, with its own button, over a Hero with two (HH-1, HH-5): three buttons at the
 * top of the page, the Header's on the right and the Hero's under its text.
 */
export const HeaderJoinedThreeButtons: Story = page(
  header({ background: "section", variant: "split", contentWidth: "wide", button: true }),
  [
    pictureHero({
      contentWidth: "wide",
      secondButtonLabel: "Book a table",
      secondButtonLink: { kind: "url", href: "https://example.com/book" },
    }),
  ],
);

/** The Header with its own band over a Hero with its picture beside the text, as before HH-1. */
export const HeaderOwnOnColoured: Story = page(header(), [pictureHero({ variant: "split" })]);

/** Joined to a Hero with its picture beside the text (HH-1), on the theme's second surface. */
export const HeaderJoinedColoured: Story = page(header({ background: "section" }), [
  pictureHero({ variant: "split" }),
]);

/** Joined to a section in reversed colours (HH-1): the Header takes them, with no line between. */
export const HeaderJoinedReversed: Story = page(
  header({ background: "section", sticky: true, scrollStyle: "solid" }),
  [textSection("inverse")],
);

/** Joined to a section in the page's colours (HH-1): it keeps its own band, as it looks the same. */
export const HeaderJoinedPageColours: Story = page(header({ background: "section" }), [
  textSection("page"),
]);

/**
 * The logo and its light version for dark backgrounds (HH-2), with the dark colours of the theme
 * the story is shown in, as the export works them out from the site's.
 */
const logosIn = (theme: unknown) => ({
  logo: "logo",
  logoOnDark: "logoLight",
  darkGrounds: darkGroundsOf(
    THEME_PRESETS.find((preset) => preset.preset === theme) ?? DEFAULT_THEME,
  ),
});

/** A page whose Header shows the logos (HH-2), in the story's theme. */
const logoPage = (header: readonly NodeDoc[], content: readonly NodeDoc[]): Story => ({
  args: { nodes: [] },
  render: (_args, { globals }) => (
    <SitePage header={header} content={content} context={logosIn(globals.theme)} />
  ),
});

/**
 * The Header on a Hero's picture under a dark overlay, with the logo alone (HF-1): as before HH-2,
 * and as a site without a logo for dark backgrounds still is.
 */
export const HeaderLogoOnPicture: Story = {
  args: { nodes: [] },
  render: () => (
    <SitePage
      header={header({
        background: "section",
        sticky: true,
        scrollStyle: "shadow",
        logoPlace: "instead",
      })}
      content={[pictureHero()]}
      context={{ logo: "logo" }}
    />
  ),
};

/**
 * The Header on a Hero's picture under a dark overlay (HH-2): the logo for dark backgrounds, in its
 * light colours.
 */
export const HeaderLogoOnDark: Story = logoPage(
  header({ background: "section", sticky: true, scrollStyle: "shadow", logoPlace: "instead" }),
  [pictureHero()],
);

/**
 * The same once the page has scrolled (HH-2): solid in the page's colours, with the logo on a light
 * page and still the light one on a dark page.
 */
export const HeaderLogoOnDarkScrolled: Story = {
  ...HeaderLogoOnDark,
  play: async ({ canvasElement }) => {
    // As the "sticky" behaviour marks it once the page has scrolled.
    const header = within(canvasElement).getByRole("banner") as unknown as Marked;
    header.setAttribute("data-scrolled", "");
  },
};

/**
 * The Header with its own band (HH-2): the logo on a light theme, the logo for dark backgrounds on
 * a dark one.
 */
export const HeaderLogoOnDarkTheme: Story = logoPage(header({ logoPlace: "beside" }), [
  textSection("page"),
]);
