import type { NodeDoc } from "@webforge/model";

/** The section or element `type` as a story places it, its defaults under `props`. */
type Place = (type: string, id: string, props: Readonly<Record<string, unknown>>) => NodeDoc;

/** See-through Backgrounds the page's text, or the theme's own on them, couldn't be read on (#3017). */
const GROUNDS = ["primary/40", "primary/80", "accent-800/80", "[#1f6feb]/70"] as const;

const LINKED = '<p>Baked before seven, every day. <a href="#">See what is in the oven</a>.</p>';
const LINK = { kind: "url", href: "https://example.com/" };

/** Text, a mark and an outlined button in sections on `colors` with each see-through Background. */
export const seeThroughSections = (place: Place, colors: "page" | "inverse"): NodeDoc[] =>
  GROUNDS.map((lookBackground, at) =>
    place("Section", `see-through-${colors}-${at}`, {
      colors,
      lookBackground,
      content: [
        place("Text", `see-through-text-${colors}-${at}`, { text: LINKED }),
        place("List", `see-through-list-${colors}-${at}`, {
          icon: "check",
          items: [place("ListItem", `see-through-item-${colors}-${at}`, { text: "Baked here" })],
        }),
        place("Button", `see-through-button-${colors}-${at}`, {
          label: "Book now",
          link: LINK,
          style: "outline",
        }),
      ],
    }),
  );

/**
 * What has a colour of its own under its Background: a banner, an Announcement bar, and a Hero laid
 * out for a picture with none placed; and an element's on its section's.
 */
export const seeThroughBands = (place: Place): NodeDoc[] => [
  place("CallToAction", "see-through-banner", {
    variant: "banner",
    lookBackground: "primary/20",
    buttonLink: LINK,
  }),
  place("AnnouncementBar", "see-through-bar", { lookBackground: "primary/40" }),
  place("Hero", "see-through-hero", {
    variant: "background",
    overlay: "20",
    lookBackground: "primary-200",
    buttonLink: LINK,
  }),
  place("Section", "see-through-inside", {
    lookBackground: "primary",
    content: [
      place("Text", "see-through-inside-text", {
        text: LINKED,
        lookBackground: "base-200/40",
        lookPadding: "m",
      }),
    ],
  }),
];

/** The classes those Backgrounds are drawn with, which no source file writes out either. */
export const SEE_THROUGH_BACKGROUNDS: readonly string[] = [
  ...GROUNDS,
  "primary/20",
  "base-200/40",
].map((ground) => `bg-${ground}!`);

/**
 * The names of the text colours the theme works out for those (`textOnName`), which their
 * stylesheets have, as no source file writes them out. A test holds the list to what's drawn.
 */
export const SEE_THROUGH_NAMES: readonly string[] = [
  ...[
    "1f6feb-o70--from--base-content--over--base-100",
    "accent-800-o80--from--base-content--over--base-100",
    "primary-o40--from--base-content--over--base-100",
    "primary-o80--from--primary-content--over--base-100",
    "1f6feb-o70--from--base-content--over--other",
    "accent-800-o80--from--base-content--over--other",
    "primary-o40--from--base-content--over--other",
    "primary-o80--from--primary-content--over--other",
    "primary-o20--from--base-content--over--base-100",
    "neutral-o20--from--neutral-content--over--primary-200",
    // With the label of an outlined button with the pointer on it.
  ].flatMap((ground) => [`on-${ground}`, `label-on-${ground}`]),
  "on-base-200-o40--from--primary-content--over--primary",
];
