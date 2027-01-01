import stylesheets from "virtual:webforge-theme-css";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { type NodeDoc, pastedCopies, type ThemeTokens } from "@webforge/model";
import {
  CURATED_THEMES_A,
  CURATED_THEMES_B,
  CURATED_THEMES_C,
  CURATED_THEMES_D,
} from "@webforge/themes";
import { withSampleLinks } from "./bindings.js";
import { ABOVE_THE_HEADER } from "./catalogue/announcement-bar.js";
import { BELOW_THE_FOOTER } from "./catalogue/contact-buttons.js";
import { siteLibrary, starterLayout } from "./catalogue/index.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderNodesToHtml } from "./render-static.js";
import type { RenderContext } from "./schema.js";
import { OWN_COLOURS_THEME } from "./stories/own-colours-theme.js";
import { photo } from "./stories/site-nodes.js";

/** The classes the export gives a page's `<body>` (`BODY_CLASS` in the pipeline). */
const BODY_CLASS = "flex min-h-screen flex-col bg-base-100 font-sans text-base-content";

/** A node of `type` with the id `id`: `props` over the component's defaults. */
const node = (type: string, id: string, props: Record<string, unknown> = {}): NodeDoc => ({
  type,
  props: { ...structuredClone(siteLibrary.components[type]?.defaults ?? {}), ...props, id },
});

/**
 * A page with every section the Add panel offers, each as it's added, between the starter Header
 * and Footer: the last section on the theme's inverse colours (2.4), as a dark band. What the Add
 * panel puts above the Header (the Announcement bar, 6.4) is above it here too. The Contact buttons
 * (6.16d), which stay at the screen's corner, have stories of their own.
 */
function samplePage(): string {
  const { header, footer } = starterLayout("Rosa's Bakery");
  const sectionTypes = Object.entries(siteLibrary.components)
    .filter(([type, def]) => def.place === "section" && !BELOW_THE_FOOTER.has(type))
    .map(([type]) => type);
  const above = sectionTypes.filter((type) => ABOVE_THE_HEADER.has(type));
  const types = sectionTypes.filter((type) => !ABOVE_THE_HEADER.has(type));
  const sections = types.map((type, at) =>
    node(type, `section-${at}`, at === types.length - 1 ? { colors: "inverse" } : {}),
  );
  return laidOut(
    [...above.map((type) => node(type, type.toLowerCase())), ...header],
    sections,
    footer,
  );
}

/**
 * `sections` between `header` and `footer`, laid out as the export lays out a page: the sections
 * in `<main id="main">`, which the theme's alternating sections count (2.13d). Each button has a
 * link, so it shows.
 */
function laidOut(header: NodeDoc[], sections: NodeDoc[], footer: NodeDoc[]): string {
  const ids = new Set<string>();
  const html = (nodes: NodeDoc[]) =>
    renderNodesToHtml(
      pastedCopies(
        nodes.map((node) => withSampleLinks(siteLibrary, node)),
        ids,
      ),
      siteLibrary,
      SAMPLE_CONTEXT,
    );
  return `${html(header)}<main id="main" class="flex-1">${html(sections)}</main>${html(footer)}`;
}

/**
 * A short page for comparing themes side by side (2.13d): a Hero, Features and Stats as cards,
 * Testimonials on the theme's reversed colours and a Call to action, between the Header and
 * Footer. It shows each theme's cards, headings, corners and photos, its sections' rhythm, and
 * a reversed band: light under a dark-first theme, dark under a light one.
 */
function comparisonPage(): string {
  const { header, footer } = starterLayout("Rosa's Bakery");
  const section = (type: string, props: Record<string, unknown> = {}) =>
    node(type, type.toLowerCase(), props);
  return laidOut(
    header,
    [
      section("Hero"),
      section("Features", { variant: "cards" }),
      section("Testimonials", { variant: "cards", colors: "inverse" }),
      section("Stats", { variant: "cards" }),
      section("CallToAction"),
    ],
    footer,
  );
}

/**
 * The person's own colours in a reversed section (#2946), as each is drawn there: a title, a
 * border and an icon, on Surface and on a card in the second surface, made lighter to be read; and
 * backgrounds and a gradient, in the colours as they were chosen.
 */
function ownColoursPage(): string {
  const { header, footer } = starterLayout("Rosa's Bakery");
  const boxed = { lookPadding: "m", lookCorners: "large" };
  /** A Columns of one title each, in `look`. */
  const titles = (id: string, looks: readonly Readonly<Record<string, unknown>>[]) =>
    node("Columns", id, {
      columns: looks.map((look, at) =>
        node("Column", `${id}-${at}`, {
          content: [
            node("Heading", `${id}-${at}-title`, { text: "Fresh bread", size: "medium", ...look }),
          ],
        }),
      ),
    });
  return laidOut(
    header,
    [
      node("Section", "reversed", {
        colors: "inverse",
        content: [
          node("Heading", "title", { text: "Baked every day", size: "large", color: "own-blue" }),
          node("Icon", "icon", { icon: "wheat", size: "large", color: "own-blue" }),
          node("Columns", "card", {
            ...boxed,
            lookBackground: "base-200",
            lookBorder: "thin",
            lookBorderColor: "own-blue",
            columns: ["own-blue", "own-orange"].map((color) =>
              node("Column", `card-${color}`, {
                content: [
                  node("Icon", `icon-${color}`, { icon: "wheat", size: "large", color }),
                  node("Heading", `on-${color}`, { text: "Fresh bread", size: "medium", color }),
                ],
              }),
            ),
          }),
          titles("grounds", [
            { ...boxed, lookBackground: "own-blue" },
            { ...boxed, lookBackground: "own-orange", color: "base-100" },
            {
              ...boxed,
              lookGradientDirection: "toRight",
              lookGradientFrom: "own-blue",
              lookGradientTo: "own-orange",
            },
          ]),
        ],
      }),
    ],
    footer,
  );
}

/**
 * What a theme with outlined buttons draws on a Background someone chose (#2979): a List's icon and
 * buttons on each theme colour, and a Call to action's banner on one and on a surface, which cover
 * the dark band the theme colours it for.
 */
function onBackgroundsPage(): string {
  const { header, footer } = starterLayout("Rosa's Bakery");
  return laidOut(
    header,
    [
      ...["primary", "secondary", "accent", "neutral"].map((lookBackground) =>
        node("Section", `on-${lookBackground}`, {
          lookBackground,
          content: [
            node("List", `list-${lookBackground}`, {
              icon: "check",
              items: [node("ListItem", `item-${lookBackground}`, { text: "Fresh every morning" })],
            }),
            node("Button", `main-${lookBackground}`, { label: "Book now" }),
            node("Button", `filled-${lookBackground}`, { label: "Order bread", style: "primary" }),
          ],
        }),
      ),
      ...["primary", "base-200"].map((lookBackground) =>
        node("CallToAction", `banner-${lookBackground}`, { variant: "banner", lookBackground }),
      ),
    ],
    footer,
  );
}

/**
 * The playful look (#1570–#1572, #1574) as Pop draws it: cards, plans, steps and tags that take
 * turns, and a tilted picture and button, their Hard shadows and a card's on the page and in the
 * Reversed sections.
 */
function playfulPage(): string {
  const { header, footer } = starterLayout("Rosa's Ices");
  const section = (type: string, id: string, props: Record<string, unknown> = {}) =>
    node(type, id, props);
  const tags = (id: string, tagColors: string) =>
    node("List", id, {
      style: "tags",
      tagColors,
      items: ["Vegan", "Gluten free", "Nut free", "Made today"].map((text, at) =>
        node("ListItem", `${id}-${at}`, { text }),
      ),
    });
  const tilted = (id: string) => [
    node("Image", `photo-${id}`, {
      image: { mediaId: "photo", alt: "The counter" },
      width: "small",
      rounded: true,
      lookShadow: "large",
      lookTilt: "left",
    }),
    node("Button", `book-${id}`, {
      label: "Book a party",
      lookShadow: "small",
      lookTilt: "right",
    }),
  ];
  return laidOut(
    header,
    [
      node("Section", "intro", {
        content: [
          node("Heading", "title", { text: "Forty flavours, one small shop", size: "large" }),
          tags("same", "same"),
          tags("turns", "turns"),
          ...tilted("page"),
        ],
      }),
      section("Features", "turning", { variant: "cards", cardColors: "turns" }),
      section("Steps", "steps", { variant: "cards" }),
      section("Steps", "turning-steps", { variant: "cards", cardColors: "turns" }),
      section("Stats", "stats", { variant: "cards", colors: "inverse" }),
      section("Section", "reversed", { colors: "inverse", content: tilted("reversed") }),
      section("Pricing", "pricing", { variant: "cards", cardColors: "turns" }),
      section("Testimonials", "wall", { variant: "wall", cardColors: "turns" }),
    ],
    footer,
  );
}

/**
 * An Image's shadow round its picture's own corners (#1571): rounded, with a caption, with a border
 * and a Background, in each frame, and square where Appearance's Corners says so.
 */
function pictureShadowsPage(): string {
  const { header, footer } = starterLayout("Rosa's Ices");
  const shadowed = (id: string, props: Record<string, unknown>) =>
    node("Image", id, {
      image: { mediaId: "photo", alt: "The counter" },
      width: "small",
      rounded: true,
      lookShadow: "large",
      ...props,
    });
  const pictures = [
    shadowed("rounded", {}),
    shadowed("captioned", { caption: "On Mill Street" }),
    shadowed("edged", { caption: "On Mill Street", lookBorder: "thick", lookBackground: "accent" }),
    shadowed("browser", { frame: "browser" }),
    shadowed("phone", { frame: "phone" }),
    shadowed("square", { lookCorners: "none" }),
  ];
  return laidOut(header, [node("Section", "pictures", { content: pictures })], footer);
}

/** A small site for the page to be part of: its name in Site Settings, and a menu. */
const SAMPLE_CONTEXT: RenderContext = {
  ...EDITOR_RENDER_CONTEXT,
  image: (id) => (id === "photo" ? photo : null),
  setting: (key) => (key === "general.name" ? "Rosa's Bakery" : undefined),
  navigation: [
    { label: "Home", href: "#", current: true },
    { label: "Our story", href: "#", current: false },
    { label: "Menu", href: "#", current: false },
    { label: "Book a table", href: "#", current: false, button: true },
  ],
};

/** The page in `preset`'s theme, as a document of its own: its stylesheet and the page. */
function themedDocument(preset: string, page: string): string {
  return `<!doctype html>
<html lang="en" data-theme="${preset}">
<head><meta charset="utf-8"><style>${stylesheets[preset] ?? ""}</style></head>
<body class="${BODY_CLASS}">${page}</body>
</html>`;
}

/** What the story reads of its iframe: its document's height and fonts, and its own height. */
type FramedPage = {
  readonly style: { height: string };
  readonly contentDocument: {
    readonly documentElement: { readonly scrollHeight: number };
    readonly fonts: { readonly ready: Promise<unknown> };
  } | null;
};

/** The sample page in `preset`'s theme, in an iframe as tall as the page. */
function ThemedPage({ preset, page }: { readonly preset: string; readonly page: string }) {
  return (
    <iframe
      title={`The ${preset} theme`}
      srcDoc={themedDocument(preset, page)}
      style={{ display: "block", width: "100%", border: 0 }}
      onLoad={(event) => {
        // The package has no DOM types (it renders in Node): the parts of the frame used here.
        const frame = event.currentTarget as unknown as FramedPage;
        const fit = () => {
          const height = frame.contentDocument?.documentElement.scrollHeight ?? 0;
          frame.style.height = `${height}px`;
        };
        fit();
        // Again once its fonts are in, which change the page's height.
        void frame.contentDocument?.fonts.ready.then(fit);
      }}
    />
  );
}

/**
 * The themes (2.13, S3): every section in each preset, as the export styles it, for the product
 * owner's review that they look distinct. Each theme is a page of its own (`own-theme`): the
 * toolbar's theme doesn't apply, so the visual tests show each once.
 */
const meta = {
  title: "Themes",
  tags: ["own-theme"],
  parameters: { a11y: { context: "iframe" } },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** One story per preset: the whole sample page. */
const pageOf = (preset: string): Story => ({
  name: preset,
  render: () => <ThemedPage preset={preset} page={samplePage()} />,
});

export const Bistro: Story = pageOf("bistro");
export const Atelier: Story = pageOf("atelier");
export const Workshop: Story = pageOf("workshop");
export const Clarity: Story = pageOf("clarity");
export const Meridian: Story = pageOf("meridian");
export const Darkroom: Story = pageOf("darkroom");
export const Market: Story = pageOf("market");
export const Gazette: Story = pageOf("gazette");
export const Harbour: Story = pageOf("harbour");
export const Linen: Story = pageOf("linen");
export const Studio: Story = pageOf("studio");
export const Playground: Story = pageOf("playground");
export const Neon: Story = pageOf("neon");
export const Ember: Story = pageOf("ember");
export const Pop: Story = pageOf("pop");

/** Cards and tags that take turns, Hard shadows and a tilt, in the theme made for them (#1575). */
export const Playful: Story = {
  name: "Pop: turns, tags, tilts and Hard shadows",
  render: () => <ThemedPage preset="pop" page={playfulPage()} />,
};

/** A Hard shadow round an Image's own corners, which a soft one blurs (#1571). */
export const PictureShadows: Story = {
  name: "Pop: shadows round pictures",
  render: () => <ThemedPage preset="pop" page={pictureShadowsPage()} />,
};

/** The person's own colours in a reversed section of a theme that has some (#2946). */
export const OwnColoursReversed: Story = {
  name: "Your colours, reversed",
  render: () => <ThemedPage preset={OWN_COLOURS_THEME.preset} page={ownColoursPage()} />,
};

/** Buttons and marks on a chosen Background, in a theme whose main buttons are outlined (#2979). */
export const OutlinedOnBackgrounds: Story = {
  name: "Outlined buttons on Backgrounds",
  render: () => <ThemedPage preset="atelier" page={onBackgroundsPage()} />,
};

/**
 * A batch of curated themes side by side on the comparison page, each as narrow as a phone, for
 * comparing at a glance. A batch at a time (four themes, never more than six), so each story stays
 * well inside the visual tests' time.
 */
const sideBySide = (numbers: string, batch: readonly ThemeTokens[]): Story => ({
  name: `Side by side: ${numbers}`,
  render: () => {
    const page = comparisonPage();
    const themes = batch;
    return (
      <div
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(${themes.length}, minmax(0, 1fr))`,
          gap: "8px",
        }}
      >
        {themes.map((theme) => (
          <ThemedPage key={theme.preset} preset={theme.preset} page={page} />
        ))}
      </div>
    );
  },
});

/** Themes 1–4 (2.13a, redone in 2.13d). */
export const SideBySide1to4: Story = sideBySide("1–4", CURATED_THEMES_A);

/** Themes 5–8 (2.13b). */
export const SideBySide5to8: Story = sideBySide("5–8", CURATED_THEMES_B);

/** Themes 9–12 (2.13c). */
export const SideBySide9to12: Story = sideBySide("9–12", CURATED_THEMES_C);

/** The themes added since (#1556, #1557, #1575). */
export const SideBySide13to15: Story = sideBySide("13–15", CURATED_THEMES_D);
