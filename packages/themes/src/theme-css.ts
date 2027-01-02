import {
  CARD_TURN_COLORS,
  CARD_TURNS_CLASS,
  COLOR_ROLES,
  CUSTOM_CODE_CLASS,
  DEFAULT_THEME,
  EDGE_CLASS,
  type FontRef,
  type Ground,
  INVERSE_THEME,
  LINKS_AS_TEXT_CLASS,
  labelledText,
  MAIN_FILL,
  MOVING_STRIP_CLASS,
  type Oklch,
  ON_GROUND_CLASS,
  ONE_PLAN_CLASS,
  OWN_COLOR_PREFIX,
  OWN_DRAWING_CLASS,
  PAGE_PALETTE_CLASS,
  PARTLY_HOVERED_VARIANTS,
  PICTURE_PLACE_CLASS,
  PICTURE_ROW_CLASS,
  PICTURE_ROWS_CLASS,
  PICTURE_ROWS_RIGHT_CLASS,
  PICTURE_STRIP_CLASS,
  parseEdge,
  parseTextOn,
  ROUND_HOVERED_VARIANT,
  SHADE_STEPS,
  SHADED_ROLES,
  TEXT_SIZES,
  TEXT_STYLES,
  type ThemeTokens,
  TICKS_CLASS,
  TILTED_CLASS,
  TURNED_CARD_CLASS,
  textOnVariable,
  WALL_CLASS,
} from "@webforge/model";
import { inverseColors, ownColorOf, resolveColorRef, shadeOf } from "./colors.js";
import { FIELD_RULES, fieldEdgeValue, RING_RULES } from "./control-rules.js";
import { isStriped, looksSame } from "./ground-colours.js";
import { inEvenSection, labelOnGround, textOnGround } from "./text-on-ground.js";

/** Each corner token in CSS, as daisyUI's own themes use them. */
const RADIUS: Readonly<Record<ThemeTokens["radius"]["box"], string>> = {
  none: "0rem",
  s: "0.25rem",
  m: "0.5rem",
  l: "1rem",
  xl: "2rem",
  full: "9999px",
};

/** Each text size token in CSS, as Tailwind's own scale has them. */
const TEXT_SIZE: Readonly<Record<ThemeTokens["typeScale"]["h1"]["size"], string>> = {
  xs: "0.75rem",
  sm: "0.875rem",
  base: "1rem",
  lg: "1.125rem",
  xl: "1.25rem",
  "2xl": "1.5rem",
  "3xl": "1.875rem",
  "4xl": "2.25rem",
  "5xl": "3rem",
  "6xl": "3.75rem",
};

const LEADING: Readonly<Record<ThemeTokens["typeScale"]["h1"]["leading"], string>> = {
  tight: "1.25",
  normal: "1.5",
  relaxed: "1.625",
};

/** Narrower than this, a page is on a phone: Tailwind's `md`, where layouts change. */
const PHONE_WIDTH = "48rem";

/** The largest page title on a phone: a 375 px screen fits a few words of it per line. */
const PHONE_H1_MAX = "4xl";

/** Tailwind's spacing unit for each spacing token: every padding, margin and gap scales with it. */
const SPACING_UNIT: Readonly<Record<ThemeTokens["spacing"], string>> = {
  compact: "0.225rem",
  normal: "0.25rem",
  roomy: "0.275rem",
};

const BUTTON_RADIUS: Readonly<Record<ThemeTokens["buttons"]["shape"], string>> = {
  square: "0rem",
  rounded: "0.5rem",
  pill: "9999px",
};

const BUTTON_HEIGHT: Readonly<Record<ThemeTokens["buttons"]["size"], string>> = {
  s: "2rem",
  m: "2.5rem",
  l: "3rem",
};

/** The text's colour, which a *Hard* shadow and the outline of a card with one are drawn in (#1570). */
const TEXT_COLOUR = "var(--color-base-content)";

/** A *Hard* shadow `px` down and to the right of its box (#1570), or `across` to the right. */
function hardShadow(px: number, colour = TEXT_COLOUR, across = px): string {
  return `${across === 0 ? "0" : `${across}px`} ${px}px 0 ${colour}`;
}

/**
 * Tailwind's shadow scale for each shadow token (#423), which every `shadow-*` class draws from:
 * none at all, Tailwind's own (soft, which needs nothing written), twice as dark, or hard (#1570):
 * solid and in the text's colour, down and to the right of its box.
 */
const SHADOW_SCALE: Readonly<Record<ThemeTokens["shadow"], Readonly<Record<string, string>>>> = {
  none: {
    "2xs": "0 0 #0000",
    xs: "0 0 #0000",
    sm: "0 0 #0000",
    md: "0 0 #0000",
    lg: "0 0 #0000",
    xl: "0 0 #0000",
    "2xl": "0 0 #0000",
  },
  soft: {},
  strong: {
    "2xs": "0 1px rgb(0 0 0 / 0.1)",
    xs: "0 1px 2px 0 rgb(0 0 0 / 0.1)",
    sm: "0 1px 3px 0 rgb(0 0 0 / 0.2), 0 1px 2px -1px rgb(0 0 0 / 0.2)",
    md: "0 4px 6px -1px rgb(0 0 0 / 0.2), 0 2px 4px -2px rgb(0 0 0 / 0.2)",
    lg: "0 10px 15px -3px rgb(0 0 0 / 0.2), 0 4px 6px -4px rgb(0 0 0 / 0.2)",
    xl: "0 20px 25px -5px rgb(0 0 0 / 0.2), 0 8px 10px -6px rgb(0 0 0 / 0.2)",
    "2xl": "0 25px 50px -12px rgb(0 0 0 / 0.5)",
  },
  hard: {
    "2xs": hardShadow(1),
    xs: hardShadow(1),
    sm: hardShadow(2),
    md: hardShadow(4),
    lg: hardShadow(6),
    xl: hardShadow(8),
    "2xl": hardShadow(10),
  },
};

/**
 * Tailwind's inner shadow scale for each shadow token, which every `inset-shadow-*` class draws
 * from (the dialog's inner shadow, 3.13b): none at all for a theme without shadows, Tailwind's own,
 * or twice as dark, as {@link SHADOW_SCALE}. *Hard* has the strong one: a solid edge inside a box
 * would read as a border on two of its sides.
 */
const STRONG_INSET_SHADOWS = {
  "2xs": "inset 0 1px rgb(0 0 0 / 0.1)",
  xs: "inset 0 1px 1px rgb(0 0 0 / 0.1)",
  sm: "inset 0 2px 4px rgb(0 0 0 / 0.1)",
};
const INSET_SHADOW_SCALE: Readonly<
  Record<ThemeTokens["shadow"], Readonly<Record<string, string>>>
> = {
  none: { "2xs": "inset 0 0 #0000", xs: "inset 0 0 #0000", sm: "inset 0 0 #0000" },
  soft: {},
  strong: STRONG_INSET_SHADOWS,
  hard: STRONG_INSET_SHADOWS,
};

/**
 * daisyUI's own `transition` of its buttons, as its `.btn` has it; the pipeline's CSS test holds
 * the two equal, so an upgrade that changes it is noticed.
 */
const BUTTON_FADE = ["color", "background-color", "border-color", "box-shadow", "transform"]
  .map((property) => `${property} 0.2s cubic-bezier(0, 0, 0.2, 1)`)
  .join(", ");

/**
 * The Shadow hover effect's shadow (2.12), which a person chooses for an element: the theme's
 * large shadow, or Tailwind's own where the theme has none, so the effect never disappears.
 */
const HOVER_SHADOW: Readonly<Record<ThemeTokens["shadow"], string>> = {
  none: "0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)",
  soft: "0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)",
  strong: "0 10px 15px -3px rgb(0 0 0 / 0.2), 0 4px 6px -4px rgb(0 0 0 / 0.2)",
  hard: hardShadow(6),
};

const hoverShadowValue = (tokens: ThemeTokens) =>
  `  --wf-hover-shadow: ${HOVER_SHADOW[tokens.shadow]};`;

/**
 * The hover's shadow again, for a palette inside the page's (#1570): a variable's colours are those
 * of where it's set, so a *Hard* one set on the page alone would be in the page's text colour in a
 * reversed section too. The others are black everywhere.
 */
const hoverShadowInPalette = (tokens: ThemeTokens) =>
  tokens.shadow === "hard" ? [hoverShadowValue(tokens)] : [];

/**
 * A raised card's shadow (2.13d): the theme's medium shadow, or Tailwind's own where the theme has
 * none, so a raised card never looks flat.
 */
const RAISED_SHADOW: Readonly<Record<ThemeTokens["shadow"], string>> = {
  none: "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)",
  soft: "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)",
  strong: "0 4px 6px -1px rgb(0 0 0 / 0.2), 0 2px 4px -2px rgb(0 0 0 / 0.2)",
  hard: hardShadow(4),
};

/** A corner token in CSS, as the site draws it: for Theme Studio's corner scale (2.3b). */
export const radiusCss = (token: ThemeTokens["radius"]["box"]): string => RADIUS[token];

/**
 * A shadow token's medium shadow in CSS, as the site draws it: for Theme Studio's scale (2.3b).
 * `textColour` is the text's colour where it's drawn, a *Hard* one's: the editor's window has none
 * of the site's.
 */
export function shadowCss(token: ThemeTokens["shadow"], textColour: string): string {
  if (token === "none") return "none";
  if (token === "hard") return hardShadow(4, textColour);
  return (
    SHADOW_SCALE[token].md ?? "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)"
  );
}

/** Headings' letter spacing for each tracking token (2.13d). */
const HEADING_TRACKING: Readonly<Record<ThemeTokens["headings"]["tracking"], number>> = {
  tight: -0.02,
  normal: 0,
  wide: 0.04,
};

/** Titles in the heading font: headings 1–6, whatever the element that sets them. */
const TITLES = ":is(h1, h2, h3, h4, h5, h6).font-heading";

/** The letter spacing capitals and small capitals add, which they need to read well (2.13d). */
const CAPS_TRACKING = 0.06;

/** A photo's corners for each corner token (2.13d); `rounded` keeps the box corners. */
const IMAGE_RADIUS: Readonly<Record<ThemeTokens["images"]["corners"], string | undefined>> = {
  square: "0",
  rounded: undefined,
  soft: "1.5rem",
};

/**
 * Every second section of the exported page (2.13d): `main`'s sections, whatever else it holds.
 * The canvas has its own, whose DOM is Puck's: the engine's `CANVAS_EVEN_SECTIONS`, through
 * {@link ThemeCssOptions.evenSections} (A19).
 */
export const PAGE_EVEN_SECTIONS = "#main > section:nth-child(even of section)";

/**
 * Rules for every second section of each of `selectors` (a selector of those sections), not one on
 * reversed colours, which keeps its own, followed by `then` (" .wf-card"), setting `declaration`.
 * Each selector is a rule of its own, never one selector list: a browser drops a rule whose
 * selector it can't read, so one without `:has()` (Firefox ESR 115, which the canvas's needs) still
 * stripes the exported page, and one without `:nth-child(… of …)` (before Chromium 111, Safari 9
 * and Firefox 113) shows its sections all on the page's surface.
 */
function evenSectionRules(
  selectors: readonly string[],
  then: string,
  declaration: string,
): string[] {
  return selectors.flatMap((selector) => [
    `  ${selector}:not([data-theme])${then} {`,
    `    ${declaration}`,
    "  }",
  ]);
}

/** daisyUI's look the theme gives its main buttons (#423): their own, or outline or ghost. */
const BUTTON_LOOK: Readonly<Record<ThemeTokens["buttons"]["style"], string | undefined>> = {
  filled: undefined,
  outline: "btn-outline",
  ghost: "btn-ghost",
};

const FALLBACKS: Readonly<Record<FontRef["fallback"], string>> = {
  "sans-serif": "ui-sans-serif, system-ui, sans-serif",
  serif: "ui-serif, Georgia, serif",
  monospace: "ui-monospace, monospace",
};

/** `color` as daisyUI writes it: `oklch(55% 0.2 30)`. */
export function oklchCss({ l, c, h }: Oklch): string {
  const round = (value: number, places: number) => Number(value.toFixed(places));
  return `oklch(${round(l * 100, 3)}% ${round(c, 4)} ${round(h, 3)})`;
}

/** `font` as a CSS font stack. The model's family names never contain `"`, `\` or `;`. */
const fontStack = (font: FontRef) => `"${font.family}", ${FALLBACKS[font.fallback]}`;

/** The colour scheme and the colour roles of a palette, as each daisyUI theme declares them. */
const roleValues = (colors: ThemeTokens["colors"], scheme: ThemeTokens["scheme"]) => [
  `  color-scheme: ${scheme};`,
  ...COLOR_ROLES.map((role) => `  --color-${role}: ${oklchCss(colors[role])};`),
];

/**
 * The values one daisyUI theme of `tokens` declares, with `colors` and `scheme`, in two groups: its
 * colours and corners, then its border, depth and noise. A daisyUI theme puts its sizes between them.
 */
function daisyValueGroups(
  tokens: ThemeTokens,
  colors: ThemeTokens["colors"],
  scheme: ThemeTokens["scheme"],
): readonly [readonly string[], readonly string[]] {
  return [
    [
      ...roleValues(colors, scheme),
      `  --radius-selector: ${RADIUS[tokens.radius.selector]};`,
      `  --radius-field: ${RADIUS[tokens.radius.field]};`,
      `  --radius-box: ${RADIUS[tokens.radius.box]};`,
    ],
    [
      `  --border: ${tokens.border === "thick" ? "2px" : "1px"};`,
      `  --depth: ${tokens.effects.depth ? 1 : 0};`,
      `  --noise: ${tokens.effects.noise ? 1 : 0};`,
    ],
  ];
}

/** One daisyUI theme of `tokens`, with `colors`, by `name`. */
function daisyTheme(
  tokens: ThemeTokens,
  name: string,
  colors: ThemeTokens["colors"],
  options: { readonly default: boolean; readonly scheme: ThemeTokens["scheme"] },
): string {
  const [coloursAndCorners, edges] = daisyValueGroups(tokens, colors, options.scheme);
  return [
    '@plugin "daisyui/theme" {',
    `  name: "${name}";`,
    `  default: ${options.default};`,
    ...coloursAndCorners,
    // The same in every daisyUI theme.
    "  --size-selector: 0.25rem;",
    "  --size-field: 0.25rem;",
    ...edges,
    "}",
  ].join("\n");
}

/** The custom properties one daisyUI theme of `tokens` declares, with `colors` and `scheme`. */
const daisyValues = (
  tokens: ThemeTokens,
  colors: ThemeTokens["colors"],
  scheme: ThemeTokens["scheme"],
): string[] => daisyValueGroups(tokens, colors, scheme).flat();

/**
 * The links' colour, which each palette declares: a custom property inherits as its value, already
 * resolved with the colours around it. Links not always underlined are in the main colour, apart
 * from the text (WCAG 1.4.1).
 */
const linkColorValue = (tokens: ThemeTokens) =>
  `  --wf-link-color: ${tokens.links.underline === "always" ? "currentColor" : "var(--color-primary)"};`;

/** What every palette of `colors` says for itself, as it's worked out from that palette's own. */
const ownPaletteValues = (tokens: ThemeTokens, colors: ThemeTokens["colors"]) => [
  linkColorValue(tokens),
  fieldEdgeValue(colors),
];

/** Whether the theme's links are underlined, as the variable its link rules read. */
const linkDecoration = (tokens: ThemeTokens) =>
  `  --wf-link-decoration: ${tokens.links.underline === "always" ? "underline" : "none"};`;

/** Each text style's size, line height and weight, as the variables Tailwind's `text-*` read. */
const typeScaleDeclarations = (tokens: ThemeTokens) =>
  TEXT_STYLES.flatMap((style) => {
    const step = tokens.typeScale[style];
    return [
      `  --text-${style}: ${TEXT_SIZE[step.size]};`,
      `  --text-${style}--line-height: ${LEADING[step.leading]};`,
      `  --text-${style}--font-weight: ${step.weight};`,
    ];
  });

/**
 * The page title's size on phones (#419): a size smaller, and never above 4xl, so a display size
 * (a 6xl title) doesn't overflow a phone's width; the default theme's 5xl is 4xl there.
 */
function phoneTitleRules(tokens: ThemeTokens): string[] {
  const h1 = TEXT_SIZES.indexOf(tokens.typeScale.h1.size);
  const phoneStep = Math.min(Math.max(h1 - 1, 0), TEXT_SIZES.indexOf(PHONE_H1_MAX));
  const phoneH1 = TEXT_SIZE[TEXT_SIZES[phoneStep] ?? tokens.typeScale.h1.size];
  return [
    `@media (width < ${PHONE_WIDTH}) {`,
    "  :root {",
    `    --text-h1: ${phoneH1};`,
    "  }",
    "}",
  ];
}

/** The colour roles' shades in `colors`, as the variables the shade utilities read. */
const roleShades = (colors: ThemeTokens["colors"]) =>
  SHADED_ROLES.flatMap((role) =>
    SHADE_STEPS.map(
      (step) => `  --wf-color-${role}-${step}: ${oklchCss(shadeOf(colors[role], step))};`,
    ),
  );

/**
 * The person's own colours (TC-1a, #1217) and their shades, in the page's colours or reversed
 * sections', as the variables their utilities read (`text-own-sky-300`). A background has a
 * variable of its own (#2946): it's the colour as chosen in reversed sections too, so it's declared
 * once, with the page's colours. An id is letters and digits
 * only (`@webforge/model`), so it goes into a variable's name as it is; a name never goes in.
 */
const ownColorValues = (tokens: ThemeTokens, palette: "colors" | "inverse") =>
  (tokens.ownColors ?? []).flatMap(({ id }) => {
    const color = ownColorOf(tokens, id, "mark", palette);
    return color === undefined
      ? []
      : [
          `  --wf-color-own-${id}: ${oklchCss(color)};`,
          ...(palette === "colors" ? [`  --wf-ground-own-${id}: ${oklchCss(color)};`] : []),
          ...SHADE_STEPS.map(
            (step) => `  --wf-color-own-${id}-${step}: ${oklchCss(shadeOf(color, step))};`,
          ),
        ];
  });

/**
 * An edge's line (`edgeName`, #3015): in the colour of the button's words where its fill looks like
 * what it's on, and none where it doesn't, or where the theme's main buttons have no fill.
 */
function edgeOf(
  tokens: ThemeTokens,
  { fill, ground }: NonNullable<ReturnType<typeof parseEdge>>,
  palette: "colors" | "inverse",
  inPlace: (ground: Ground) => Ground,
): "currentColor" | "initial" {
  const unfilled = fill === MAIN_FILL && BUTTON_LOOK[tokens.buttons.style] !== undefined;
  const filled = fill === MAIN_FILL ? { on: "primary" } : inPlace(fill);
  const lost = !unfilled && looksSame(tokens, filled, inPlace(ground), palette);
  return lost ? "currentColor" : "initial";
}

/**
 * The text's colour on each Background of `textsOn` (`textOnName`), as the variables their classes
 * read (#2974), the labels that read on it (`labelOnName`) and buttons' edges (`edgeName`). A name is
 * made of colours only, so it goes into a variable's as it is; one with a colour the theme lacks is
 * left out.
 */
const textOnValues = (
  tokens: ThemeTokens,
  palette: "colors" | "inverse",
  textsOn: readonly string[],
  inPlace: (ground: Ground) => Ground = (ground) => ground,
) =>
  textsOn.flatMap((name) => {
    const edge = parseEdge(name);
    if (edge !== undefined) {
      return [`  ${textOnVariable(name)}: ${edgeOf(tokens, edge, palette, inPlace)};`];
    }
    const text = labelledText(name);
    const ground = parseTextOn(text ?? name);
    if (ground === undefined) return [];
    const colourOn = text === undefined ? textOnGround : labelOnGround;
    const color = colourOn(tokens, inPlace(ground), palette);
    return color === undefined ? [] : [`  ${textOnVariable(name)}: ${oklchCss(color)};`];
  });

/**
 * {@link textOnValues} again in the sections the theme stripes (#3017), for the names that say a
 * section's own colour shows through: under the same selectors as the stripe, so the two can't
 * disagree, wherever a section is moved.
 */
function stripedTextRules(
  tokens: ThemeTokens,
  selectors: readonly string[],
  textsOn: readonly string[],
): string[] {
  if (!isStriped(tokens)) return [];
  const values = textOnValues(
    tokens,
    "colors",
    textsOn.filter((name) => /--section$/.test(name)),
    inEvenSection,
  );
  return values.length === 0
    ? []
    : evenSectionRules(selectors, "", values.map((each) => each.trim()).join("\n    "));
}

/**
 * What a palette declares besides its roles and its links' colour: the shades, own colours and the
 * text's on the Backgrounds in `textsOn`.
 */
const shadeValues = (
  tokens: ThemeTokens,
  palette: "colors" | "inverse",
  textsOn: readonly string[],
) => [
  ...roleShades(palette === "inverse" ? inverseColors(tokens) : tokens.colors),
  ...ownColorValues(tokens, palette),
  ...textOnValues(tokens, palette, textsOn),
];

/**
 * The page's palette again, for a card in a Reversed section ({@link PAGE_PALETTE_CLASS}, #1592):
 * all that a Reversed section changes, from the functions the page's own block is written with, and
 * nothing else of the theme's, as its corners, spacing and hover timing are already around the
 * card. It means the palette the page shows, not a light one: a second palette for the page (#1036)
 * gives this class the same.
 */
const pagePaletteValues = (tokens: ThemeTokens, textsOn: readonly string[]) => [
  ...roleValues(tokens.colors, tokens.scheme),
  ...ownPaletteValues(tokens, tokens.colors),
  ...shadeValues(tokens, "colors", textsOn),
];

/**
 * The colour utilities of the person's own colours (TC-1a): each one's, and its shades', reading
 * the variables {@link ownColorValues} declares, so a new value needs no new compile. Tailwind's
 * `bg-`, `from-` and `to-` read `--background-color-*` before `--color-*`; a shade is the same in both.
 */
const ownColorUtilities = (tokens: ThemeTokens) =>
  (tokens.ownColors ?? []).flatMap(({ id }) => [
    `  --color-own-${id}: var(--wf-color-own-${id});`,
    `  --background-color-own-${id}: var(--wf-ground-own-${id});`,
    ...SHADE_STEPS.map((step) => `  --color-own-${id}-${step}: var(--wf-color-own-${id}-${step});`),
  ]);

/** Whether `color` is dark: under half way in OKLCH lightness, as a dark page's surface is. */
export const isDarkColour = (color: Oklch): boolean => color.l < 0.5;

/** Whether `colors` make a dark page: a dark surface. */
const schemeOf = (colors: ThemeTokens["colors"]): ThemeTokens["scheme"] =>
  isDarkColour(colors["base-100"]) ? "dark" : "light";

/**
 * The colours of `tokens` that are dark ({@link isDarkColour}), in the page's colours and in
 * reversed sections' (2.4), as colour refs without an opacity: the roles, the colour roles' shades,
 * and the person's own colours (TC-1a) with theirs. The Header shows Site Settings' logo for dark
 * backgrounds on them (HH-2): its render context has them as data, which site components read
 * without this package.
 */
export function darkGroundsOf(tokens: ThemeTokens): {
  readonly colors: readonly string[];
  readonly inverse: readonly string[];
} {
  const shaded = (base: string) => [base, ...SHADE_STEPS.map((step) => `${base}-${step}`)];
  const refs = [
    ...COLOR_ROLES.filter((role) => !(SHADED_ROLES as readonly string[]).includes(role)),
    ...SHADED_ROLES.flatMap(shaded),
    ...(tokens.ownColors ?? []).flatMap(({ id }) => shaded(`${OWN_COLOR_PREFIX}${id}`)),
  ];
  const dark = (palette: "colors" | "inverse") =>
    refs.filter((ref) => {
      const resolved = resolveColorRef(tokens, ref, "ground", palette);
      return resolved !== undefined && isDarkColour(resolved.color);
    });
  return { colors: dark("colors"), inverse: dark("inverse") };
}

/**
 * The buttons as the theme draws them (#423), whatever a component's classes: every button's
 * corners square or pill if its shape says so (rounded keeps the theme's field corners, as
 * buttons always had), the default size's height in its size (daisyUI's own variables, on the
 * button, so fields keep theirs; icon buttons and the small and large sizes keep their own), and
 * the main buttons in its style, as daisyUI's outline or ghost buttons, hover included; never a
 * Button set to Filled (`wf-filled`, PH2-14).
 */
function buttonRules(tokens: ThemeTokens): string[] {
  const look = BUTTON_LOOK[tokens.buttons.style];
  return [
    "@layer utilities {",
    ...(tokens.buttons.shape === "rounded"
      ? []
      : [
          "  .btn:not(.btn-circle, .btn-square) {",
          "    --radius-field: var(--wf-button-radius);",
          "  }",
        ]),
    "  .btn:not(.btn-xs, .btn-sm, .btn-md, .btn-lg, .btn-xl, .btn-circle, .btn-square) {",
    "    --size: var(--wf-button-height);",
    "  }",
    ...(look === undefined
      ? []
      : [
          "  .btn-primary:not(.btn-outline, .btn-ghost, .btn-link, .wf-filled) {",
          `    @apply ${look};`,
          "  }",
          // On a dark band (the Call to action, a Hero over its photo), in the band's text colour.
          "  .bg-neutral .btn-primary:not(.btn-outline, .btn-ghost, .btn-link, .wf-filled) {",
          "    --btn-color: var(--color-neutral-content);",
          "    --btn-fg: var(--color-neutral);",
          "  }",
        ]),
    "}",
    // A Hero's second button is outlined (HH-5): beside main buttons already outlined, it's a text
    // link, so the two never look alike. A utility, so it's in the stylesheet only where a page has
    // one: a site without a second button exports as it did.
    ...(look === "btn-outline" ? ["@utility wf-second-button {", "  @apply btn-link;", "}"] : []),
  ];
}

/**
 * What makes the links of an item with a Background take its text's colour, underlined whatever the
 * theme says, as nothing else tells one from the text around it (WCAG 1.4.1): the theme's own link
 * colour is Brand, which can't be read on every Background (#2974). A utility, so it's in the
 * stylesheet only where a page has such an item. Marked to win: a reversed section's own rule, which
 * is in no layer, sets the link colour on the same element.
 */
const LINKS_AS_TEXT_RULE = [
  `@utility ${LINKS_AS_TEXT_CLASS} {`,
  "  --wf-link-color: currentColor !important;",
  "  --wf-link-decoration: underline !important;",
  "}",
] as const;

/** An item with a colour of its own for when it's hovered, by its class (`lookHoverColor`). */
const HAS_HOVER_COLOUR = ':is([class^="hover:bg-"], [class*=" hover:bg-"], [class*=":hover:bg-"])';

/**
 * While everything round an item that has a colour for it is hovered ({@link ROUND_HOVERED_VARIANT}).
 * Not while only some of it is, which is when the pointer is outside the nearest, so that shows its
 * colour at rest. As weak as the item's class at rest, so its own colour when hovered wins.
 */
const ROUND_HOVERED_RULE = [
  `@custom-variant ${ROUND_HOVERED_VARIANT} {`,
  "  @media (hover: hover) {",
  `    :where(${HAS_HOVER_COLOUR}:hover) &:not(:where(${HAS_HOVER_COLOUR}:not(:hover) *)) {`,
  "      @slot;",
  "    }",
  "  }",
  "}",
] as const;

/**
 * While at least one of what's round an item that has a colour for it is hovered, or two, and not all
 * ({@link PARTLY_HOVERED_VARIANTS}, #3078): the pointer is on the section, and beside a box in it.
 */
const PARTLY_HOVERED_RULES = PARTLY_HOVERED_VARIANTS.flatMap((name, at) => {
  const hovered = Array.from({ length: at + 1 }, () => `${HAS_HOVER_COLOUR}:hover`).join(" ");
  return [
    `@custom-variant ${name} {`,
    "  @media (hover: hover) {",
    `    :where(${hovered}) &:where(${HAS_HOVER_COLOUR}:not(:hover) *) {`,
    "      @slot;",
    "    }",
    "  }",
    "}",
  ];
});

/** The canvas's selector of a row's child holding an element with a class: `ThemeCssOptions`'. */
type CanvasChild = (className: string) => string;

/** The selectors of a row's children with a class: the site's, then, on the canvas, the canvas's. */
const childrenWith = (
  site: readonly string[],
  canvas: readonly string[],
  canvasChild: CanvasChild | undefined,
): string[] => [
  ...site.map((name) => `.${name}`),
  ...(canvasChild === undefined ? [] : canvas.map(canvasChild)),
];

/**
 * A button that isn't on one of the page's surfaces ({@link ON_GROUND_CLASS}, #2979), a utility, so
 * it's in the stylesheet only where a page has one. All of it is marked to win over the theme's own
 * rule for a dark band ({@link buttonRules}), whose colours a Background covers.
 * - An outlined one is in the text's colour, a main one in a theme that outlines those included. At rest it takes
 *   it from the text itself, so it changes with a Background that changes when hovered. Hovered, it's
 *   filled with that colour as it is: daisyUI darkens the fill, on which the label may not be read.
 * - A second button drawn as a text link has no fill, so its label keeps the text's colour.
 * - `--wf-rest` is for one whose text has another colour than its own at rest: over a Hero's overlay,
 *   where a Text colour someone chose is the title's and the text's, not the buttons' (#3076).
 * - Not on paper, which has no Background on it: there it's as it always was.
 */
function onGroundRule(tokens: ThemeTokens): string[] {
  const look = BUTTON_LOOK[tokens.buttons.style];
  const main = look === undefined ? "" : ", .btn-primary:not(.wf-filled)";
  // Where the main button is outlined the second is a text link, which has no fill, hovered or not.
  const others =
    look === "btn-outline"
      ? ".btn-disabled, :disabled, .wf-second-button"
      : ".btn-disabled, :disabled";
  const fill = (state: string) => `      &:${state} { --btn-bg: var(--wf-ink) !important; }`;
  return [
    `@utility ${ON_GROUND_CLASS} {`,
    "  @media not print {",
    `    &:is(.btn-outline${main}):not(${others}) {`,
    "      --btn-color: var(--wf-ink) !important;",
    "      --btn-fg: var(--wf-paper) !important;",
    "      --btn-rest-fg: var(--wf-rest, currentColor);",
    ...(look === "btn-ghost"
      ? ["      &.btn-outline:not(:hover, :active, :focus-visible) {"]
      : ["      &:not(:hover, :active, :focus-visible) {"]),
    "        --btn-border: var(--wf-rest, currentColor) !important;",
    "      }",
    `      @media (hover: hover) {`,
    `  ${fill("hover")}`,
    "      }",
    fill("active"),
    "    }",
    ...(look === "btn-outline"
      ? [
          "    &.wf-second-button {",
          "      --btn-color: var(--wf-rest, currentColor) !important;",
          "      --btn-fg: var(--wf-rest, currentColor) !important;",
          "      --btn-bg: #0000 !important;",
          "      --btn-border: #0000 !important;",
          "    }",
        ]
      : []),
    "  }",
    "}",
  ];
}

/**
 * A filled button's edge ({@link EDGE_CLASS}, #3015): its border, which it always has, in the colour
 * `--wf-edge` gives, or in its own where that gives none. So nothing changes size as it comes and goes.
 * Not on paper, nor on a button that's off. Not marked to win: as a utility it's over daisyUI's own rule
 * already, and a border that the site's own stylesheet gives the button stays.
 */
const EDGE_RULE = [
  `@utility ${EDGE_CLASS} {`,
  "  @media not print {",
  "    &:not(.btn-disabled, :disabled) {",
  "      border-color: var(--wf-edge, var(--btn-border));",
  "    }",
  "  }",
  "}",
] as const;

/**
 * The same edge on a main button on a dark band of its component's own (a Call to action's banner), in
 * a theme whose Brand looks like its Neutral: by the stylesheet alone, so that the button's classes, and
 * every site in a curated theme, whose never do, are as they were. Where a Background covers the band, the
 * button has {@link ON_GROUND_CLASS}, and its edge goes by that Background. On one device alone, its own edge
 * ({@link EDGE_RULE}) wins there, as this rule weighs nothing (`:where`).
 */
function bandEdgeRules(tokens: ThemeTokens): string[] {
  const edge = (palette: "colors" | "inverse") =>
    looksSame(tokens, { on: "primary" }, { on: "neutral" }, palette) ? "currentColor" : "initial";
  const [page, inverse] = [edge("colors"), edge("inverse")];
  if (page === "initial" && inverse === "initial") return [];
  const filled = BUTTON_LOOK[tokens.buttons.style] === undefined ? "" : ".wf-filled";
  return [
    `:root, [data-theme="${tokens.preset}"], .${PAGE_PALETTE_CLASS} { --wf-band-edge: ${page}; }`,
    `[data-theme="${INVERSE_THEME}"] { --wf-band-edge: ${inverse}; }`,
    "@layer utilities {",
    "  @media not print {",
    `    :where(.bg-neutral .btn-primary${filled}:not(.btn-outline, .btn-ghost, .btn-link, .btn-disabled, :disabled, .${ON_GROUND_CLASS})) {`,
    "      border-color: var(--wf-band-edge, var(--btn-border));",
    "    }",
    "  }",
    "}",
  ];
}

/**
 * Cards that take the theme's colours in turn (#1641), as utilities, so they're in the stylesheet
 * only where a page has such a row: a site without one exports as it did.
 * - The row (`wf-card-turns`) gives each of its cards that takes a turn (`wf-turned-card`) its two
 *   colours, by its place among them, in {@link CARD_TURN_COLORS}' order, on
 *   the site and, by `canvasChild`, on the canvas. Each selector is a rule of its own, so a browser
 *   that can't read one keeps the others.
 * - The card draws in them, whatever card style the theme has (`!important`: `section .wf-card`
 *   outweighs a class), and so do its links, underlined whatever the theme says, as nothing else
 *   tells one from the text around it (WCAG 1.4.1). Where nothing gave it colours (an unpublished card on
 *   the canvas; a browser without `:nth-child(… of …)`), it draws in a plain card's.
 */
function cardTurnRules(canvasChild: CanvasChild | undefined): string[] {
  const turns = childrenWith([TURNED_CARD_CLASS], [TURNED_CARD_CLASS], canvasChild).flatMap(
    (card) =>
      CARD_TURN_COLORS.flatMap((role, index) => [
        `  & > :nth-child(${CARD_TURN_COLORS.length}n + ${index + 1} of ${card}) {`,
        `    --wf-turn: var(--color-${role});`,
        `    --wf-turn-text: var(--color-${role}-content);`,
        "  }",
      ]),
  );
  return [
    `@utility ${CARD_TURNS_CLASS} {`,
    ...turns,
    "}",
    `@utility ${TURNED_CARD_CLASS} {`,
    "  --wf-link-color: currentColor;",
    "  --wf-link-decoration: underline;",
    "  background-color: var(--wf-turn, var(--color-base-200)) !important;",
    "  color: var(--wf-turn-text, var(--color-base-content));",
    "}",
  ];
}

/**
 * A section, Header or Footer that holds a tilted element (#1572) cuts what's turned past the page's
 * own edge, where its space inside is none, or the page would scroll sideways. Only the outermost,
 * which is as wide as the page: one in a column would cut a corner that has room. As a utility, so
 * only a site with such an element has it.
 */
const TILTED_RULE = [
  `@utility ${TILTED_CLASS} {`,
  "  :is(section, header, footer):not(section *):has(&) {",
  "    overflow-x: clip;",
  "  }",
  "}",
] as const;

/**
 * Rows whose pictures take turns on the left and the right (#1635), as utilities, so they're in the
 * stylesheet only where a page has such rows. The list says which of its rows with a picture
 * (`wf-picture-row`) have it on the right, by `--wf-picture-side`, the picture's `order`: a row
 * without one isn't counted, so no two in turn are on the same side. The canvas
 * counts the rows that show a place for a picture too, among themselves. In a browser without
 * `:nth-child(… of …)` every picture is on the left.
 */
function pictureRowRules(canvasChild: CanvasChild | undefined): string[] {
  const rows = childrenWith(
    [PICTURE_ROW_CLASS],
    [PICTURE_ROW_CLASS, PICTURE_PLACE_CLASS],
    canvasChild,
  );
  const right = (name: string, which: "even" | "odd") => [
    `@utility ${name} {`,
    ...rows.flatMap((row) => [
      `  & > :nth-child(${which} of ${row}) {`,
      "    --wf-picture-side: 1;",
      "  }",
    ]),
    "}",
  ];
  return [...right(PICTURE_ROWS_CLASS, "even"), ...right(PICTURE_ROWS_RIGHT_CLASS, "odd")];
}

/** Lucide's tick (ISC), as a mask: only its shape counts, so it's in whatever colour is behind it. */
const TICK =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 6 9 17l-5-5'/%3E%3C/svg%3E\")";

/**
 * Bulleted lists with ticks for bullets (#1589), at any depth in the text it's on; a numbered list
 * keeps its numbers. A utility, so only a site that uses it has it.
 * - An empty `::before` with a mask, so a screen reader reads an item's text alone, in `--wf-tick`,
 *   else the text's colour.
 * - An empty marker, never `list-style: none`, with which Safari no longer says it's a list.
 * - A visitor's own high-contrast colours, and a printer, leave out a background: the tick is one,
 *   so it takes the system's text colour in the first and is kept in the second.
 */
const TICK_RULES: readonly string[] = [
  `@utility ${TICKS_CLASS} {`,
  // The class twice, to outweigh running text's own list classes.
  `  &.${TICKS_CLASS} ul {`,
  '    list-style-type: "";',
  "    padding: 0;",
  "  }",
  "  & ul > li {",
  "    position: relative;",
  "    padding-inline-start: 1.75em;",
  "  }",
  "  & ul > li::before {",
  '    content: "";',
  "    position: absolute;",
  "    inset-inline-start: 0;",
  // In the middle of the first line, whatever the theme's line height.
  "    top: calc((var(--text-body--line-height, 1.5) - 1) * 0.5em);",
  "    width: 1em;",
  "    height: 1em;",
  "    background-color: var(--wf-tick, currentColor);",
  // Chrome and Edge know only the prefixed one until 120, and would draw a filled square without it.
  `    -webkit-mask: ${TICK} center / contain no-repeat;`,
  `    mask: ${TICK} center / contain no-repeat;`,
  "    print-color-adjust: exact;",
  "  }",
  "  @media (forced-colors: active) {",
  "    & ul > li::before {",
  "      background-color: CanvasText;",
  "      forced-color-adjust: none;",
  "    }",
  "  }",
  "}",
];

/**
 * A quotation in running text (#3143), such as an imported post's: a line at its side, in the
 * colour of the text, which can be read wherever the text can. The line and its indent are the Quote
 * element's (`catalogue/quote.tsx`), which a test holds. A rule, not classes on every text, as few
 * texts have a quotation and every page would carry them.
 *
 * Not a quote a component draws, which has classes (a testimonial's, a Quote's), nor what a
 * component of the site's own or Custom Code wrote: either may use these class names itself.
 */
const QUOTATION_RULE: readonly string[] = [
  "@layer components {",
  "  :is(.text-body, .collapse-content)",
  `    blockquote:not([class], .${OWN_DRAWING_CLASS} *, .${CUSTOM_CODE_CLASS} *) {`,
  "    margin-block: calc(var(--spacing) * 4);",
  "    border-inline-start: 4px solid;",
  "    padding-inline-start: calc(var(--spacing) * 6);",
  "  }",
  "}",
];

/**
 * Where lines break (#1923): a title's are about as long as each other, and a paragraph's last has
 * more than one word where the browser can manage it. One that knows neither value breaks as it
 * always has. Components, not classes on every text: no page's HTML changes, and a class the person
 * adds still wins, where Tailwind would put its own `text-pretty` over their `text-nowrap`.
 *
 * A post's title and summary in Latest posts are named by where they are: its title's size is
 * Scrolling text's too.
 *
 * `text-wrap-style` and not `text-wrap`, which would also let a line wrap again inside something
 * that keeps it on one. Both pass down to what's inside, so what isn't a title or running text there
 * is put back: a List's tags and who said a Quote. So is a plan's name with a badge after it, which
 * would count as its last word: the name broke at a hyphen to even them out.
 */
const LINE_BREAK_RULES: readonly string[] = [
  "@layer components {",
  "  .text-h1, .text-h2, .text-h3, .site-post-card > h2, .site-post-card > h3, .site-post-row > h2, .site-post-row > h3 { text-wrap-style: balance; }",
  "  .text-body:not(table), .collapse-content, .site-testimonial blockquote, .site-quote, .site-post-card > p, .site-post-row > p { text-wrap-style: pretty; }",
  "  .text-h3:has(.badge), .site-list-item.rounded-selector, .site-quote figcaption { text-wrap-style: auto; }",
  "}",
];

/**
 * The arrow of an open question or Accordion item, for a visitor who prefers less motion (#1542):
 * daisyUI turns it only for the others, so it would look closed. It turns at once. Utilities, so
 * only a site with one has its rule.
 */
const OPEN_ARROW_RULES: readonly string[] = ["site-faq-item", "site-accordion-item"].flatMap(
  (item) => [
    `@utility ${item} {`,
    "  @media (prefers-reduced-motion: reduce) {",
    "    &[open].collapse-arrow > .collapse-title::after {",
    "      transform: translateY(-50%) rotate(225deg);",
    "    }",
    "  }",
    "}",
  ],
);

/** The most parts of a plan beside its details: its image or icon, name, price, description, button and a canvas hint. */
const PLAN_PARTS = 6;

/**
 * A single plan as wide as its section (#1589), as a utility on its row, so only a site that uses
 * it has it. From where cards sit side by side: its details take two thirds, their lists in two
 * columns, and the rest of it one third; below that it's a card as any other. `shownCards` are more
 * selectors of a row's child, besides the site's own: the canvas's, where the child is Puck's
 * wrapper, and one a visitor wouldn't see doesn't count. With nothing under *What's included*, the
 * rest of the plan has the whole width, or what its image leaves: `emptyTexts` are more selectors of what's only in a text
 * with nothing in it, besides the site's own. A browser without `:has()` leaves the room empty.
 */
function onePlanRules(shownCards: readonly string[], emptyTexts: readonly string[]): string[] {
  const rule = (selector: string, ...declarations: readonly string[]) => [
    `    ${selector} {`,
    ...declarations.map((each) => `      ${each};`),
    "    }",
  ];
  const gap = "calc(var(--spacing) * 10)";
  const empty = [
    "> .site-pricing-details:empty",
    ...["> div:empty", "> div > p:only-child:empty", ...emptyTexts].map(
      (text) => `> .site-pricing-details ${text}`,
    ),
  ].join(", ");
  const alone = [
    { child: "& > .site-pricing-plan:only-child", plan: "& > .site-pricing-plan:only-child" },
    ...shownCards.map((card) => {
      const child = `& > :nth-child(1 of ${card}):nth-last-child(1 of ${card})`;
      return { child, plan: `${child} > .site-pricing-plan` };
    }),
  ];
  return [
    `@utility ${ONE_PLAN_CLASS} {`,
    `  @media (width >= ${PHONE_WIDTH}) {`,
    ...alone.flatMap(({ child, plan }) => {
      const details = `${plan} > .site-pricing-details`;
      const bare = `${plan}:has(${empty})`;
      return [
        ...rule(child, "width: 100%"),
        // The gaps between the parts are margins: a row with none would leave a gap of its own.
        ...rule(
          plan,
          "display: grid",
          "grid-template-columns: minmax(0, 1fr) minmax(0, 2fr)",
          `grid-template-rows: repeat(${PLAN_PARTS}, auto) 1fr`,
          `gap: 0 ${gap}`,
        ),
        ...rule(`${plan} > *`, "grid-column: 1"),
        ...rule(`${plan} > * + *`, "margin-top: calc(var(--spacing) * 4)"),
        ...rule(details, "grid-area: 1 / 2 / -1", "margin-top: 0"),
        ...rule(`${details} :is(ul, ol):not(li *)`, "columns: 2", `column-gap: ${gap}`),
        // Level with the image or the name beside it.
        ...rule(`${details} :is(ul, ol):not(li *):first-child`, "margin-top: 0"),
        ...rule(`${details} li`, "break-inside: avoid"),
        ...rule(`${bare}:not(:has(> picture))`, "grid-template-columns: minmax(0, 1fr)"),
        ...rule(`${bare}:not(:has(> picture)) > .site-pricing-details`, "grid-area: auto / 1"),
        // An image keeps its third, the size it's fetched at, and the rest goes beside it.
        ...rule(`${bare}:has(> picture) > *`, "grid-area: auto / 2"),
        ...rule(`${bare} > picture`, "grid-area: 1 / 1 / -1"),
        ...rule(`${bare} > picture + *`, "margin-top: 0"),
      ];
    }),
    "  }",
    "}",
  ];
}

/** From where a wall has two columns, and three: Tailwind's `sm` and `lg`, as its row's widths. */
const WALL_TWO_WIDTH = "40rem";
const WALL_THREE_WIDTH = "64rem";

/**
 * A wall of testimonials (#1601), as a utility on their row, so only a site that uses it has it:
 * CSS columns, each card at its own height, none split between two. The row's own classes centre one
 * to three cards side by side, which these leave: a browser fills columns by height, and with so
 * few leaves one empty. Four go in two columns, for the same reason, in the middle and as wide as
 * two of three. `shownCards` are more selectors of a card, besides the site's own: the canvas's,
 * where one a visitor wouldn't see doesn't count. Each is a rule of its own, and stands inside
 * `:has()`, so it can hold no `:has()` itself. Without `:has()` the cards stay in rows.
 *
 * A column's edge is a cut in Safari: it would take the top off a card lifted under the pointer, and
 * the shadow off the last one. So the space between cards is part above each and part below, which
 * the row takes back at its own edges, and each is an inline box, whose space no browser leaves out
 * at the top of a column, as each does with a block's, and Safari not always.
 */
function wallRules(shownCards: readonly string[]): string[] {
  const space = (steps: number) => `calc(var(--spacing) * ${steps})`;
  // The gap, in two: a card lifts by 1, and its shadow falls further.
  const [above, below] = [2, 4];
  const gap = space(above + below);
  const from = (width: string, ...rules: readonly string[]) => [
    `  @media (width >= ${width}) {`,
    ...rules.map((rule) => `    ${rule}`),
    "  }",
  ];
  return [
    `@utility ${WALL_CLASS} {`,
    ...[".site-testimonial", ...shownCards].flatMap((card) => {
      const atLeast = (count: number) => `&:has(> :nth-child(${count} of ${card}))`;
      return [
        ...from(
          WALL_TWO_WIDTH,
          `${atLeast(4)} { display: block; columns: 2; column-gap: ${gap}; margin-block: ${space(-above)} ${space(-below)}; }`,
          `${atLeast(4)} > * { display: inline-block; width: 100%; margin-block: ${space(above)} ${space(below)}; vertical-align: top; break-inside: avoid; }`,
          // The card itself, which lays out what's in it, where nothing is around it.
          `${atLeast(4)} > .site-testimonial { display: inline-flex; }`,
        ),
        ...from(
          WALL_THREE_WIDTH,
          `${atLeast(4)}:not(:has(> :nth-child(5 of ${card}))) { width: calc((200% - ${gap}) / 3); margin-inline: auto; }`,
          `${atLeast(5)} { columns: 3; }`,
        ),
      ];
    }),
    "}",
  ];
}

/** How much of the next picture shows at a strip's edge, of its width. */
const PEEK = 0.25;

/** The fewest and the most pictures that can be too many to show at once: one over two, and over six. */
const FEWEST_TOO_MANY = 3;
const MOST_TOO_MANY = 7;

/**
 * A Gallery's row of pictures (#1667), as a utility on its strip, so only a site that uses it has
 * it. Its classes say how many go across (`--wf-across`) and their space (`--wf-gap`, in the theme's
 * spacing unit). Where there are more, each is a little narrower, so a quarter of the next shows; where
 * they all fit, they share the strip as a grid's columns do. CSS counts them: `--wf-count`, up to one
 * more than can go across.
 *
 * On the canvas (`shownCards`, its selectors of a picture a visitor would see) one that isn't
 * published has a width too, but isn't counted. That counts inside `:has()`, which the site's own
 * rules do without, for Firefox ESR 115.
 */
function pictureStripRules(shownCards: readonly string[]): string[] {
  const picture = "> .site-gallery-slide";
  const counts = Array.from(
    { length: MOST_TOO_MANY - FEWEST_TOO_MANY + 1 },
    (_, index) => FEWEST_TOO_MANY + index,
  );
  const more = "clamp(0, var(--wf-count, 0) - var(--wf-across), 1)";
  const gaps = `var(--spacing) * var(--wf-gap) * (var(--wf-across) - 1 + ${more})`;
  const across = `(var(--wf-across) + ${PEEK} * ${more})`;
  const onCanvas = shownCards.length > 0;
  return [
    `@utility ${PICTURE_STRIP_CLASS} {`,
    `  & ${picture}${onCanvas ? `, & > :has(${picture})` : ""} {`,
    `    flex: 0 0 calc((100% - ${gaps}) / ${across});`,
    "    min-width: 0;",
    "    scroll-snap-align: start;",
    "  }",
    ...counts.flatMap((count) => {
      const first = `& ${picture}:first-child:nth-last-child(n + ${count})`;
      return [
        `  ${first}, ${first} ~ * { --wf-count: ${count}; }`,
        ...shownCards.map(
          (card) => `  &:has(> :nth-child(${count} of ${card})) { --wf-count: ${count}; }`,
        ),
      ];
    }),
    "}",
  ];
}

/**
 * A strip that runs by itself (#2093, #1573), as a utility on what holds it and its button, so only
 * a site that uses it has it:
 * - standing still, as its own classes draw it (what it holds wraps), with no button, no copies and
 *   no symbol after the last phrase: on the canvas, on paper, with less motion and with no script;
 * - in one line, once its script runs (`data-ready`), cut at both ends but not above or below, so a
 *   focus ring shows. Half a gap at each end of a set makes one set and the next as far apart as
 *   any two things in it, by default what their own classes leave (`gap-x-12`);
 * - in one line before that, where scripts run (`scripting`), so nothing moves up as the script
 *   starts, with the button's place kept. It scrolls, in case the script never comes. Not with
 *   `noScripts`, where none ever does; a browser that can't tell (Safari 16) starts standing still.
 */
function movingStripRules(noScripts: boolean): string[] {
  const view = "> [data-wf-strip-window]";
  const symbol = `${view} > * > * > :last-child > [data-wf-strip-symbol]`;
  const gap = "var(--wf-strip-gap, calc(var(--spacing) * 12))";
  const moves = "(prefers-reduced-motion: no-preference)";
  const oneLine = (state: string, overflow: string, button: string) => [
    `    &${state} {`,
    `      & ${view} { ${overflow} }`,
    `      & ${view} > * { display: flex; width: max-content; }`,
    `      & ${view} > * > * { display: flex; flex: none; flex-wrap: nowrap; column-gap: ${gap}; padding-inline: calc(${gap} / 2); white-space: nowrap; }`,
    `      & ${view} > * > * > * { flex: none; column-gap: ${gap}; }`,
    `      & ${symbol} { display: block; }`,
    `      & > [data-wf-strip-button] { ${button} }`,
    "    }",
  ];
  return [
    `@utility ${MOVING_STRIP_CLASS} {`,
    `  & > [data-wf-strip-button], & [data-wf-strip-copies], & ${symbol} { display: none; }`,
    ...(noScripts
      ? []
      : [
          `  @media screen and (scripting: enabled) and ${moves} {`,
          ...oneLine(
            ":not([data-ready]):not([data-still])",
            "overflow-x: auto; scrollbar-width: none;",
            "display: flex; visibility: hidden;",
          ),
          "  }",
        ]),
    `  @media screen and ${moves} {`,
    ...oneLine("[data-ready]", "overflow-x: clip;", "display: flex;"),
    "  }",
    // Printed part-way along, it's put back: only an important rule is over a running animation's.
    "  @media print {",
    `    & ${view} > * { transform: none !important; }`,
    "  }",
    "}",
  ];
}

/**
 * What comes in one after another on a Lively theme (5.45, MO-1): the cards of Features, Stats,
 * Team and Testimonials (`wf-card`, in their card layouts) and Pricing's plans, by its own class so
 * a plan doesn't take the theme's card look. A component whose items should stagger joins here.
 */
export const STAGGERED = [".wf-card", ".site-pricing-plan"] as const;

/** How much later each staggered item starts than the one before, and the most any waits. */
const STAGGER_STEP_MS = 100;
const STAGGER_MOST_MS = 500;

/**
 * A Lively theme's staggered cards (5.45, MO-1): each of {@link STAGGERED} waits while its section
 * waits, then comes in {@link STAGGER_STEP_MS} after the one before, up to {@link STAGGER_MOST_MS},
 * the first with the section: once the section's own Delay is over (#2153), or the cards would move
 * in while it still hides them. `motion.ts` gives the Delay as `--wf-entrance-delay`, which every
 * entrance sets back to none, as it would inherit into a section inside a delayed one.
 * Only on a page `animate.js` has marked (`data-wf-animate`): without the script, in print and for
 * visitors who prefer less motion, every card shows. A section that doesn't move (None, or the
 * first in view, shown before the page is marked) never waits, so neither do its cards. Only while
 * the section moves in (`data-wf-done` ends it), so a card's hover keeps its own timing after.
 * Never the cards of a section inside a moving Section that doesn't move itself (5.44: only a
 * page's own sections follow the theme): they move with the Section, all at once. A browser that
 * can't read the `:not()` drops the rules, and every card shows.
 * A wall's only fade in, as their section rises: one lower than its place would cross the end of its
 * column, where Safari cuts it and draws the rest at the top of the next (`wallRules`).
 */
function staggerRules(): string[] {
  const items = `:is(${STAGGERED.join(", ")}):not([data-wf-entrance] section:not([data-wf-entrance]) *)`;
  const waiting = `:root[data-wf-animate] [data-wf-entrance]:not([data-wf-shown]) ${items}`;
  const entering = `:root[data-wf-animate] [data-wf-entrance][data-wf-shown]:not([data-wf-done]) ${items}`;
  const steps = Math.round(STAGGER_MOST_MS / STAGGER_STEP_MS);
  return [
    // On screen only: a printed page shows every card, whatever the script has marked.
    "  @media screen and (prefers-reduced-motion: no-preference) {",
    "    [data-wf-entrance] {",
    "      --wf-entrance-delay: 0ms;",
    "    }",
    `    ${waiting} {`,
    "      opacity: 0%;",
    "      translate: 0 2rem;",
    "      transition: none;",
    "    }",
    `    ${waiting}:is(.${WALL_CLASS} > *) {`,
    "      translate: none;",
    "    }",
    `    ${entering} {`,
    "      transition-property: opacity, translate;",
    "      transition-duration: 700ms;",
    "      transition-timing-function: ease-out;",
    "      transition-delay: var(--wf-entrance-delay);",
    "    }",
    ...Array.from({ length: steps }, (_, index) => {
      const nth = index + 2;
      return [
        `    ${entering}:nth-child(${nth === steps + 1 ? `n + ${nth}` : nth}) {`,
        `      transition-delay: calc(var(--wf-entrance-delay) + ${(index + 1) * STAGGER_STEP_MS}ms);`,
        "    }",
      ];
    }).flat(),
    "  }",
  ];
}

/**
 * The Header's *Hard* shadow (#1570), straight down: it's as wide as the window, so one to the right
 * too would leave a gap at the window's left edge. By the classes its scroll styles have, `sm` and
 * `md`, which a test holds to the Header's; a Shadow the person chose for it still wins. Not while
 * it's hidden above the window, where the shadow would show as a line at the top.
 */
const HEADER_SHADOW_RULES: readonly string[] = (
  [
    ["sm", 2],
    ["md", 4],
  ] as const
).flatMap(([step, px]) => [
  `  .site-header:is(.shadow-${step}, .data-scrolled\\:shadow-${step}[data-scrolled]):not([data-hidden]) {`,
  `    --tw-shadow: ${hardShadow(px, TEXT_COLOUR, 0)};`,
  "  }",
]);

/**
 * The theme's style (2.13d, PH2-15), each only when it isn't as every site always looked, so the
 * default theme's stylesheet is as it was:
 * - headings (titles in the heading font) in capitals or small capitals, and their tracking;
 * - cards (`wf-card`: Features, Stats, Team and Testimonials) outlined or raised on the page's
 *   surface instead of flat on the second one; with the *Hard* shadow (#1570), either has an
 *   outline in the text's colour, without which a raised card's shadow has no edge to belong to;
 * - photos (an `img` with the box corners) square or softer;
 * - every second section on the second surface: one with no surface class (`@layer components`)
 *   and any section framed on the page's surface (`bg-base-100`), never one with another surface
 *   of its own (a tinted Hero, a dark band); flat cards go on the page's surface there.
 */
function styleRules(tokens: ThemeTokens, evenSections: readonly string[]): string[] {
  const { headings, cards, images } = tokens;
  const caps = headings.case !== "normal";
  const tracking = HEADING_TRACKING[headings.tracking] + (caps ? CAPS_TRACKING : 0);
  const heading = [
    ...(headings.case === "uppercase" ? ["    text-transform: uppercase;"] : []),
    ...(headings.case === "small-caps" ? ["    font-variant-caps: all-small-caps;"] : []),
    ...(tracking === 0 ? [] : [`    letter-spacing: ${Number(tracking.toFixed(2))}em;`]),
  ];
  const hard = tokens.shadow === "hard";
  const outline = `    border: var(--border) solid ${hard ? TEXT_COLOUR : "var(--color-base-300)"};`;
  const card =
    cards.style === "outlined"
      ? [outline]
      : cards.style === "raised"
        ? [...(hard ? [outline] : []), `    box-shadow: ${RAISED_SHADOW[tokens.shadow]};`]
        : [];
  const imageRadius = IMAGE_RADIUS[images.corners];
  const alternating = isStriped(tokens);
  const utilities = [
    // Titles, never a pull quote or a price in the heading font.
    ...(heading.length === 0 ? [] : [`  ${TITLES} {`, ...heading, "  }"]),
    // The line above a title (#1586), in capitals as the titles are; small capitals would be too small.
    ...(headings.case === "uppercase"
      ? [
          "  .wf-eyebrow {",
          "    text-transform: uppercase;",
          `    letter-spacing: ${CAPS_TRACKING}em;`,
          "  }",
        ]
      : []),
    // `section` outweighs the cards' own background class.
    ...(card.length === 0
      ? []
      : ["  section .wf-card {", "    background-color: var(--color-base-100);", ...card, "  }"]),
    ...(hard ? HEADER_SHADOW_RULES : []),
    ...(imageRadius === undefined
      ? []
      : ["  img.rounded-box {", `    border-radius: ${imageRadius};`, "  }"]),
    // Any section framed on the page's surface by its own class too; one with another surface of
    // its own (a tinted Hero, a dark band) keeps it.
    ...(alternating
      ? evenSectionRules(evenSections, ".bg-base-100", "background-color: var(--color-base-200);")
      : []),
    ...(alternating && cards.style === "flat"
      ? evenSectionRules(evenSections, " .wf-card", "background-color: var(--color-base-100);")
      : []),
    // Lively's cards one after another (5.45); Subtle and Off move sections only.
    ...(tokens.animations === "lively" ? staggerRules() : []),
  ];
  return [
    ...(alternating
      ? [
          "@layer components {",
          ...evenSectionRules(evenSections, "", "background-color: var(--color-base-200);"),
          "}",
        ]
      : []),
    ...(utilities.length === 0 ? [] : ["@layer utilities {", ...utilities, "}"]),
  ];
}

/** What {@link themeCss} writes besides the theme. */
export type ThemeCssOptions = {
  /**
   * More places whose every second section is striped, besides the exported page
   * ({@link PAGE_EVEN_SECTIONS}): a selector of those sections each. The canvas's CSS gives the
   * engine's (`CANVAS_EVEN_SECTIONS`), so the canvas stripes as the export does and no export
   * carries the canvas's rules (A19).
   */
  readonly evenSections?: readonly string[];
  /**
   * The canvas's selector of a row's child that holds an element with a class, where the site's
   * child is the element itself: for cards that take turns of the theme's colours (#1641) and rows
   * with a picture (#1635). The canvas's CSS gives the engine's (`canvasChild`), as {@link
   * evenSections} does, so no export carries it.
   */
  readonly canvasChild?: CanvasChild;
  /**
   * More selectors of a row's child that a visitor sees (#1589), besides the site's own, whose
   * every child is one: the canvas's CSS gives the engine's (`CANVAS_SHOWN_CARD`). No `:has()` in
   * one: a wall of testimonials counts them inside its own (#1601), where CSS takes none.
   */
  readonly shownCards?: readonly string[];
  /**
   * More selectors of what's only in a rich text with nothing in it (#1589), from the element that
   * holds the text, besides the site's own: the canvas's CSS gives the engine's
   * (`CANVAS_EMPTY_TEXT`).
   */
  readonly emptyTexts?: readonly string[];
  /** The site's own scripts never run where this CSS is used, so nothing waits for one: the canvas. */
  readonly noScripts?: boolean;
  /**
   * The Backgrounds with no text colour in the theme that the site has text on (#2974), by the name
   * of the text's (`textOnNamesIn`): each gets its variable, so a site with none has none.
   */
  readonly textsOn?: readonly string[];
};

/**
 * The site's theme as Tailwind and daisyUI source (2.1), for the site's stylesheet after Tailwind's
 * own imports:
 * - daisyUI with none of its built-in themes, and the site's own: every colour role, the corners,
 *   the border, depth and noise, named after the preset and the page's default;
 * - a second theme for sections that invert the page (`INVERSE_THEME`, 2.4): the theme's
 *   inverse colours, or its fallback (`inverseColors`);
 * - Tailwind's `@theme`: the fonts (`font-sans` for body text, `font-heading`), the spacing unit
 *   every padding, margin and gap is measured in, the type scale as `text-h1` … `text-small`, each
 *   with its weight and line height, and a hover's springy easing (`ease-spring`);
 * - shades 50–950 of the colour roles (`primary-300`), read where they're used (`@theme inline`)
 *   from variables each theme sets, so they follow inverse sections. They're fixed values: Safari
 *   16.4–17 can't compute relative colours;
 * - the shadow scale (`shadow-*`), the links' underline and the buttons' shape and height as
 *   `--wf-*` variables, which running text and the buttons' rules below use (#423);
 * - the buttons in the theme's shape, size and style ({@link buttonRules});
 * - its headings, cards, photos and sections' rhythm ({@link styleRules}).
 *
 * Every value is a token the model checked, so nothing from a site can reach the CSS as written.
 */
export function themeCss(tokens: ThemeTokens, options: ThemeCssOptions = {}): string {
  const textsOn = options.textsOn ?? [];
  const evenSections = [PAGE_EVEN_SECTIONS, ...(options.evenSections ?? [])];
  const inverse = inverseColors(tokens);
  const themes = [
    daisyTheme(tokens, tokens.preset, tokens.colors, { default: true, scheme: tokens.scheme }),
    daisyTheme(tokens, INVERSE_THEME, inverse, {
      default: false,
      scheme: schemeOf(inverse),
    }),
  ];
  return [
    '@plugin "daisyui" { themes: false; }',
    ...themes,
    "@theme {",
    `  --font-sans: ${fontStack(tokens.fonts.body)};`,
    `  --font-heading: ${fontStack(tokens.fonts.heading)};`,
    // The accent font (3.22): the `font-accent` class an element's Font of Accent gives it.
    `  --font-accent: ${fontStack(tokens.fonts.accent)};`,
    `  --spacing: ${SPACING_UNIT[tokens.spacing]};`,
    ...typeScaleDeclarations(tokens),
    ...Object.entries(SHADOW_SCALE[tokens.shadow]).map(
      ([step, shadow]) => `  --shadow-${step}: ${shadow};`,
    ),
    ...Object.entries(INSET_SHADOW_SCALE[tokens.shadow]).map(
      ([step, shadow]) => `  --inset-shadow-${step}: ${shadow};`,
    ),
    // A hover's Springy movement (2.28, `ease-spring`): it overshoots a little and settles.
    "  --ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);",
    "}",
    ...phoneTitleRules(tokens),
    "@theme inline {",
    ...SHADED_ROLES.flatMap((role) =>
      SHADE_STEPS.map((step) => `  --color-${role}-${step}: var(--wf-color-${role}-${step});`),
    ),
    ...ownColorUtilities(tokens),
    "}",
    `:root, [data-theme="${tokens.preset}"] {`,
    linkDecoration(tokens),
    // Underlined on hover and focus whatever the theme says: a link must show it's one (WCAG
    // 1.4.1), and in the main colour when it isn't always underlined, apart from the text.
    "  --wf-link-hover-decoration: underline;",
    ...ownPaletteValues(tokens, tokens.colors),
    hoverShadowValue(tokens),
    // What a button with a timed hover (2.28) transitions: daisyUI's own fade of its colours, which
    // a transition of the hover's alone would replace, then the hover's at its speed and easing,
    // Fast and Smooth unless its classes say otherwise (#2572).
    `  --wf-button-fade: ${BUTTON_FADE};`,
    "  --wf-hover-speed: 150ms;",
    "  --wf-hover-easing: cubic-bezier(0.4, 0, 0.2, 1);",
    `  --wf-button-radius: ${BUTTON_RADIUS[tokens.buttons.shape]};`,
    `  --wf-button-height: ${BUTTON_HEIGHT[tokens.buttons.size]};`,
    ...shadeValues(tokens, "colors", textsOn),
    "}",
    `[data-theme="${INVERSE_THEME}"] {`,
    ...ownPaletteValues(tokens, inverse),
    ...hoverShadowInPalette(tokens),
    ...shadeValues(tokens, "inverse", textsOn),
    "}",
    ...buttonRules(tokens),
    ...cardTurnRules(options.canvasChild),
    ...pictureRowRules(options.canvasChild),
    ...TILTED_RULE,
    ...LINKS_AS_TEXT_RULE,
    ...PARTLY_HOVERED_RULES,
    ...ROUND_HOVERED_RULE,
    ...onGroundRule(tokens),
    ...EDGE_RULE,
    ...bandEdgeRules(tokens),
    ...RING_RULES,
    ...FIELD_RULES,
    ...TICK_RULES,
    ...QUOTATION_RULE,
    ...LINE_BREAK_RULES,
    ...OPEN_ARROW_RULES,
    ...onePlanRules(options.shownCards ?? [], options.emptyTexts ?? []),
    ...wallRules(options.shownCards ?? []),
    ...pictureStripRules(options.shownCards ?? []),
    ...movingStripRules(options.noScripts === true),
    // A utility, so only a site with such a card has it.
    `@utility ${PAGE_PALETTE_CLASS} {`,
    ...pagePaletteValues(tokens, textsOn),
    ...hoverShadowInPalette(tokens),
    "}",
    ...styleRules(tokens, evenSections),
    ...stripedTextRules(tokens, evenSections, textsOn),
  ].join("\n");
}

/**
 * The tokens that are a theme's values (3.2), which {@link themeValuesCss} declares as custom
 * properties and {@link themeShape} sets to the default theme's: its colours (with its inverse
 * ones, and its own colours' values), colour scheme, corners, border, depth and noise, spacing,
 * type scale and links. The buttons' height is one too, though the buttons' other tokens aren't.
 */
export const VALUE_TOKENS = [
  "colors",
  "scheme",
  "radius",
  "border",
  "effects",
  "spacing",
  "typeScale",
  "links",
] as const satisfies readonly (keyof ThemeTokens)[];

/** One of {@link VALUE_TOKENS}. */
type ValueToken = (typeof VALUE_TOKENS)[number];

/**
 * The default theme's values, which {@link themeShape} gives every theme: each of
 * {@link VALUE_TOKENS}, and only those, each checked against its token's type. A token added to
 * the list fails to compile until its value is here.
 */
const DEFAULT_VALUES: Readonly<Required<Pick<ThemeTokens, ValueToken>>> = {
  colors: DEFAULT_THEME.colors,
  scheme: DEFAULT_THEME.scheme,
  radius: DEFAULT_THEME.radius,
  border: DEFAULT_THEME.border,
  effects: DEFAULT_THEME.effects,
  spacing: DEFAULT_THEME.spacing,
  typeScale: DEFAULT_THEME.typeScale,
  links: DEFAULT_THEME.links,
};

/**
 * A theme's shape (3.2): everything {@link themeCss} needs Tailwind and daisyUI for, with its
 * values ({@link VALUE_TOKENS}) set to the default theme's. Two themes of one shape compile to the
 * same stylesheet; the values that set them apart are custom properties, which
 * {@link themeValuesCss} declares as plain CSS. Its other tokens stay its own: they change the
 * rules, or the fonts the stylesheet loads.
 */
export function themeShape(tokens: ThemeTokens): ThemeTokens {
  return {
    ...tokens,
    ...DEFAULT_VALUES,
    inverse: inverseColors(DEFAULT_THEME),
    // Its own colours' ids, which its utilities are named for, and the default theme's main colour
    // for each: a value or a name changes no rule.
    ...(tokens.ownColors === undefined
      ? {}
      : {
          ownColors: tokens.ownColors.map(({ id }) => ({
            id,
            name: id,
            color: DEFAULT_THEME.colors.primary,
          })),
        }),
    buttons: { ...tokens.buttons, size: DEFAULT_THEME.buttons.size },
  };
}

/**
 * The line a preview's stylesheet starts its theme's values with ({@link themeValuesCss}): the
 * preview server sends what follows it alone when nothing before it changed (3.2).
 */
export const THEME_VALUES_MARKER = "/* The theme's values (Webforge preview) */";

/**
 * The values of `tokens` that its shape ({@link themeShape}) leaves to custom properties, as plain
 * CSS to follow the shape's compiled stylesheet (3.2): the page's theme, then the inverse one, each
 * under its own selectors, so a change of colour or scale needs no new compile. Outside any layer,
 * after the stylesheet, so it wins over the shape's own values (daisyUI's themes and Tailwind's
 * `@theme` are in layers). With the text's colour on each Background of `textsOn`, in the places
 * `evenSections` says too, as {@link ThemeCssOptions} has them.
 */
export function themeValuesCss(
  tokens: ThemeTokens,
  { textsOn = [], evenSections = [] }: Pick<ThemeCssOptions, "textsOn" | "evenSections">,
): string {
  const inverse = inverseColors(tokens);
  return [
    THEME_VALUES_MARKER,
    `:root, [data-theme="${tokens.preset}"] {`,
    ...daisyValues(tokens, tokens.colors, tokens.scheme),
    `  --spacing: ${SPACING_UNIT[tokens.spacing]};`,
    ...typeScaleDeclarations(tokens),
    linkDecoration(tokens),
    ...ownPaletteValues(tokens, tokens.colors),
    `  --wf-button-height: ${BUTTON_HEIGHT[tokens.buttons.size]};`,
    ...shadeValues(tokens, "colors", textsOn),
    "}",
    ...phoneTitleRules(tokens),
    `[data-theme="${INVERSE_THEME}"] {`,
    ...daisyValues(tokens, inverse, schemeOf(inverse)),
    ...ownPaletteValues(tokens, inverse),
    ...shadeValues(tokens, "inverse", textsOn),
    "}",
    `.${PAGE_PALETTE_CLASS} {`,
    ...pagePaletteValues(tokens, textsOn),
    "}",
    ...bandEdgeRules(tokens),
    ...stripedTextRules(tokens, [PAGE_EVEN_SECTIONS, ...evenSections], textsOn),
  ].join("\n");
}
