import {
  CUSTOM_CODE_CLASS,
  OWN_DRAWING_CLASS,
  RING_CLASS,
  RING_INSIDE_CLASS,
  type ThemeTokens,
} from "@webforge/model";
import { AA_LARGE, contrastRatio, mixed, SURFACES, toLab, toOklch } from "./colors.js";

// How a visitor sees what can be pressed and typed in, whatever is behind it (WCAG 1.4.11, 2.4.7):
// the ring round what the keyboard is on (#3087) and a form field's edge (#3093). Each has one rule
// here for every component, so nothing works a colour out for a place.

/**
 * The ring: a dark line between two light ones, or a light one between dark ones in a dark palette.
 * `CanvasText` and `Canvas` are the browser's own two, far enough apart that one of them is told from
 * any colour, any gradient and any picture. They follow `color-scheme`, which every palette sets.
 *
 * Its light lines are a shadow, which is also set as Tailwind's ring, as a Shadow someone chose is
 * marked important and is written with that in its list: the two are drawn together. Nothing here is
 * marked important, so a site's own stylesheet can draw a ring of its own.
 *
 * `--wf-ring-reach` is how far out it goes: less where something else is close by.
 */
const RING = [
  "    outline: 2px solid CanvasText;",
  "    outline-offset: 2px;",
  "    --tw-ring-shadow: 0 0 0 var(--wf-ring-reach, 6px) Canvas;",
  "    box-shadow: 0 0 0 var(--wf-ring-reach, 6px) Canvas;",
] as const;

/**
 * What a button's own fade and a hover's effects change (`motion.ts`), but for the shadow, whose place
 * `opacity` has: each takes the time in its place in the list, and a lift's comes after the fade's five.
 */
const AT_FOCUS = [
  "color",
  "background-color",
  "border-color",
  "opacity",
  "transform",
  "translate",
  "scale",
  "rotate",
  "filter",
] as const;

/** A card or a logo that a component of the site's own makes a link of. */
const OWN_PICTURE_LINK = `.${OWN_DRAWING_CLASS} a:not(.${RING_INSIDE_CLASS}):has(img, svg):focus-visible`;

/** What the ring goes round, while the keyboard is on it; a field, however it was reached. */
const RINGED = [
  `.${RING_CLASS}:focus-visible`,
  ".btn:focus-visible",
  ".checkbox:focus-visible",
  ".collapse:has(> summary:focus-visible)",
  ":is(.input, .textarea, .select):focus",
  OWN_PICTURE_LINK,
  // Its one picture too: a link that's part of a line is only as high as that, whatever is in it.
  `${OWN_PICTURE_LINK} > img:only-child`,
  `${OWN_PICTURE_LINK} > picture:only-child > img`,
] as const;

/**
 * The rings of a site.
 * - A picture that opens larger has it inside its edge ({@link RING_INSIDE_CLASS}), as what it's in may
 *   cut off what's outside. A shadow isn't drawn over a picture, so its light lines are a border,
 *   which would make one whose height follows its width a few pixels taller, but for its ratio.
 * - What has only its words, a link in a text above all, has a line in their colour: where they can be
 *   read, so can it, and a whole ring would cover the words beside it. As a base rule, so it's in place
 *   of the browser's own ring, which WebKit draws in one blue whatever is behind it. daisyUI takes it
 *   from a menu's links, so they have it again, inside them. Not a text being edited on the canvas.
 * - Nor what a component of the site's own or Custom Code wrote: a link there can be filled, with words
 *   that are read on its fill and lost on the page, where the line is. They keep the browser's ring.
 * - A shadow that's part of a Shadow someone chose would fade in with a button's colours: it's left
 *   out of what changes slowly while the keyboard is there.
 * - A linked picture is lifted over those that touch it, which would cover its ring. As a base rule, so
 *   one placed by its own classes stays there.
 */
export const RING_RULES: readonly string[] = [
  "@layer base {",
  `  :focus-visible:not([contenteditable], .${OWN_DRAWING_CLASS} *, .${CUSTOM_CODE_CLASS} *) {`,
  "    outline: 2px solid currentColor;",
  "    outline-offset: 2px;",
  "  }",
  `  .${RING_INSIDE_CLASS}:focus-visible img { aspect-ratio: var(--wf-ratio); }`,
  `  a.${RING_CLASS}:focus-visible { position: relative; }`,
  "}",
  "@layer utilities {",
  `  :is(${RINGED.join(", ")}) {`,
  ...RING,
  "  }",
  `  :is(.${RING_CLASS}, .btn, .checkbox, .${OWN_DRAWING_CLASS} a:has(img, svg)):focus-visible {`,
  `    transition-property: ${AT_FOCUS.join(", ")};`,
  "  }",
  `  .${RING_INSIDE_CLASS} { outline: none; }`,
  `  .${RING_INSIDE_CLASS}:focus-visible img {`,
  "    border: 6px solid Canvas;",
  "    outline: 2px solid CanvasText;",
  "    outline-offset: -4px;",
  "  }",
  "  .menu :is(li > a, li > details > summary):not(.btn):focus-visible {",
  "    outline: 2px solid currentColor;",
  "    outline-offset: -2px;",
  "  }",
  "}",
];

/** How much of the text's colour is in a field's edge, the page's being the rest, in percent. */
export const FIELD_EDGE_SHARE = 60;

/** `share` percent of `colors`' text in its page's colour, as CSS mixes them. */
export function fieldEdge(colors: ThemeTokens["colors"], share: number) {
  return toOklch(mixed([toLab(colors["base-100"]), toLab(colors["base-content"])], share / 100));
}

/**
 * The share of the text's colour a field's edge needs in `colors` to be told from the field and from
 * each of the page's surfaces: {@link FIELD_EDGE_SHARE}, or more in a theme whose text is only just
 * read on them. All of it where even that can't be told.
 */
export function fieldEdgeShare(colors: ThemeTokens["colors"]): number {
  for (let share = FIELD_EDGE_SHARE; share < 100; share += 5) {
    const edge = fieldEdge(colors, share);
    if (SURFACES.every((surface) => contrastRatio(edge, colors[surface]) >= AA_LARGE)) return share;
  }
  return 100;
}

/** daisyUI's own layer, where a class of its own for a field's colour (`input-primary`) still wins. */
const DAISY_LAYER = "daisyui.l1.l2.l3";
const EDGE =
  "color-mix(in oklab, var(--color-base-content) var(--wf-field-edge), var(--color-base-100))";

/**
 * A form field's edge: solid, so it's the same on the page, in a Reversed section and over a picture.
 * A tick box is filled as the other fields are, so its edge is always beside the page's colour.
 */
export const FIELD_RULES: readonly string[] = [
  "@layer utilities {",
  `  @layer ${DAISY_LAYER} {`,
  `    .input, .textarea, .select { --input-color: ${EDGE}; }`,
  "    .checkbox {",
  `      border-color: var(--input-color, ${EDGE});`,
  "      background-color: var(--color-base-100);",
  "    }",
  "    .checkbox:checked { background-color: var(--input-color, var(--color-base-100)); }",
  "  }",
  "}",
];

/** {@link fieldEdgeShare}'s for a palette of `colors`: a value, so the preview changes it with them. */
export const fieldEdgeValue = (colors: ThemeTokens["colors"]): string =>
  `  --wf-field-edge: ${fieldEdgeShare(colors)}%;`;
