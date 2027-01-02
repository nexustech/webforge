import { z } from "zod";
import { themeIdSchema } from "./ids.js";
import { looksSchema } from "./look.js";

/**
 * A site's theme (2.1, F-DS-1): the design tokens every page is styled from, which the themes
 * package turns into the site's daisyUI theme and Tailwind settings. People change them in the
 * Theme panel (2.3) and Theme Studio (F-DS-7); each change is one undo step.
 */

/**
 * daisyUI's colour roles, which the theme keeps (decision of 23 Oct 2026). The editor names them
 * for people: Brand (primary), Accent (secondary, accent), Surface (base) and Text (base-content).
 */
export const COLOR_ROLES = [
  "base-100",
  "base-200",
  "base-300",
  "base-content",
  "primary",
  "primary-content",
  "secondary",
  "secondary-content",
  "accent",
  "accent-content",
  "neutral",
  "neutral-content",
  "info",
  "info-content",
  "success",
  "success-content",
  "warning",
  "warning-content",
  "error",
  "error-content",
] as const;

/** One of {@link COLOR_ROLES}. */
export type ColorRole = (typeof COLOR_ROLES)[number];

/** A colour in OKLCH, as daisyUI 5 writes them: lightness 0–1, chroma, hue in degrees. */
export const oklchSchema = z.strictObject({
  l: z.number().min(0).max(1),
  c: z.number().min(0).max(0.5),
  h: z.number().min(0).max(360),
});

/** See {@link oklchSchema}. */
export type Oklch = z.infer<typeof oklchSchema>;

const colorRoleSchema = z.enum(COLOR_ROLES);

/**
 * What one of the person's own colours' ids is made of (TC-1a, #1217): lower-case letters and
 * digits, a letter first, at most 24. It goes into class names and CSS variables as it is
 * (`bg-own-<id>-300`, `--color-own-<id>`), so it holds nothing CSS reads as syntax, and no dash, so
 * a shade after it can't be taken for part of it.
 */
export const OWN_COLOR_ID_PATTERN = "[a-z][a-z0-9]{0,23}";

/** See {@link OWN_COLOR_ID_PATTERN}. */
export const ownColorIdSchema = z.string().regex(new RegExp(`^${OWN_COLOR_ID_PATTERN}$`));

/** The longest name one of the person's own colours may have: a name is never written into CSS. */
export const OWN_COLOR_NAME_MAX = 40;

/** How many colours of their own a theme may have: more than a business needs, so never in the way. */
export const OWN_COLORS_MAX = 200;

/**
 * One of the person's own colours (TC-1a, #1217): its id, which references use (`own-<id>`, so a
 * rename changes none of them), its name, and its colour.
 */
const ownColorSchema = z.strictObject({
  id: ownColorIdSchema,
  name: z.string().trim().min(1).max(OWN_COLOR_NAME_MAX),
  color: oklchSchema,
});

/** See {@link ownColorSchema}. */
export type OwnColor = z.infer<typeof ownColorSchema>;

/** A font the theme uses, by family name, and the kind of font to fall back on. */
export const fontRefSchema = z.strictObject({
  // Any family 2.2's catalogue can hold ("Noto Sans JP", "M PLUS 1p", "Mrs. Saint-Delafield"):
  // letters and digits of any script, spaces and . ' & + -. Never a quote, backslash or
  // semicolon, so the name is always safe inside a CSS string.
  family: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[\p{L}\p{N}][\p{L}\p{N} .'&+-]*$/u),
  fallback: z.enum(["sans-serif", "serif", "monospace"]),
});

/** See {@link fontRefSchema}. */
export type FontRef = z.infer<typeof fontRefSchema>;

/**
 * How links in text are underlined, as the Theme panel offers it (2.3a): always, or on hover and
 * keyboard focus only (#427).
 */
const LINK_UNDERLINES = ["always", "hover"] as const;

/**
 * How headings are set (2.13d, PH2-15): as written, in capitals, or in small capitals. Capitals
 * and small capitals get a little tracking of their own on top of {@link HEADING_TRACKINGS}.
 */
const HEADING_CASES = ["normal", "uppercase", "small-caps"] as const;

/** The letter spacing of headings (2.13d): tighter, as the font has it, or wider. */
const HEADING_TRACKINGS = ["tight", "normal", "wide"] as const;

/**
 * How cards look (2.13d): Features, Stats, Team and Testimonials cards. Flat on the second surface
 * (as they always were), outlined on the page with a border, or raised on the page with a shadow.
 */
const CARD_STYLES = ["flat", "outlined", "raised"] as const;

/** The corners of photos (2.13d): square, the theme's box corners (as always), or softer. */
const IMAGE_CORNERS = ["square", "rounded", "soft"] as const;

/**
 * How a page's sections follow one another (2.13d): all on the page's surface, or every second one
 * on the second surface. A section with colours of its own keeps them.
 */
const SECTION_RHYTHMS = ["plain", "alternating"] as const;

/** Corner sizes, smallest first (C4: people choose a size, never a value). */
const RADIUS_TOKENS = ["none", "s", "m", "l", "xl", "full"] as const;

/** Text sizes, smallest first, as Tailwind names them. */
export const TEXT_SIZES = [
  "xs",
  "sm",
  "base",
  "lg",
  "xl",
  "2xl",
  "3xl",
  "4xl",
  "5xl",
  "6xl",
] as const;

/** The text styles the type scale sets: headings 1–6, body text and small print. */
export const TEXT_STYLES = ["h1", "h2", "h3", "h4", "h5", "h6", "body", "small"] as const;

/** One of {@link TEXT_STYLES}. */
export type TextStyle = (typeof TEXT_STYLES)[number];

const radiusSchema = z.enum(RADIUS_TOKENS);

/** How one text style looks: its size, weight and line height. */
const textStepSchema = z.strictObject({
  size: z.enum(TEXT_SIZES),
  weight: z.number().int().min(300).max(800).multipleOf(100),
  leading: z.enum(["tight", "normal", "relaxed"]),
});

/** Shades of a colour (2.1), lightest first, as Tailwind names them: `primary-300`. */
export const SHADE_STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;

/** One of {@link SHADE_STEPS}. */
export type ShadeStep = (typeof SHADE_STEPS)[number];

/** Opacities a colour can be used at (2.1), in percent, as Tailwind's `/80`; none is 100. */
export const OPACITY_STEPS = [5, 10, 20, 30, 40, 50, 60, 70, 80, 90] as const;

/** The roles that have shades: the colours, not the surfaces or text. */
export const SHADED_ROLES = [
  "primary",
  "secondary",
  "accent",
  "neutral",
  "info",
  "success",
  "warning",
  "error",
] as const satisfies readonly ColorRole[];

/**
 * The `data-theme` of a section on the theme's inverse colours (2.4, F-DS-3): the second daisyUI
 * theme in the site's stylesheet. Fixed, so a section keeps its colours when the preset changes;
 * the underscore keeps it apart from every preset's name, which can't have one.
 */
export const INVERSE_THEME = "wf_inverse";

/**
 * Marks a section or element hidden in Layers (F-ED-12) on the canvas, which still draws it,
 * dimmed; the export leaves it out. The theme's alternating sections (2.13d) count only those
 * without it, so the canvas stripes as the exported page does.
 */
export const HIDDEN_ATTRIBUTE = "data-webforge-hidden";

/**
 * The class of the element that holds what one of the site's own components drew (C4). The canvas's
 * CSS keeps the drawing inside it, and leaves its section out of the alternating ones, as the
 * exported page leaves out the section until C5 (#2163).
 */
export const OWN_DRAWING_CLASS = "wf-own";

/** The class of the element that holds a Custom Code's own HTML. */
export const CUSTOM_CODE_CLASS = "site-custom-code";

/**
 * The theme colours cards take in turn (#1641): the first card Brand, the next Accent, the one
 * after Second accent, then Brand again, each with the text colour the theme pairs with it. The one
 * list: the site's stylesheet, Site Check and the tests all read it.
 */
export const CARD_TURN_COLORS = [
  "primary",
  "secondary",
  "accent",
] as const satisfies readonly ColorRole[];

/** The class on a row whose cards take the theme's colours in turn (#1641, `card-colours.ts`). */
export const CARD_TURNS_CLASS = "wf-card-turns";

/**
 * The class on each card that takes its turn, the row's own child on the site (#1641). A card
 * without it, such as a featured plan, isn't counted.
 */
export const TURNED_CARD_CLASS = "wf-turned-card";

/** The class on an element that sits at a slight angle (#1572, `motion.ts`), for its page's edges. */
export const TILTED_CLASS = "wf-tilted";

/**
 * The class that draws an item's links in its text's colour, underlined (#2974): on a Background in
 * a theme colour, where the theme's link colour, Brand, may not be readable. The theme's stylesheet
 * says how.
 */
export const LINKS_AS_TEXT_CLASS = "wf-links-as-text";

/**
 * The variant for a class that applies while what's round an item is hovered, each thing with a colour
 * for that (`lookHoverColor`), whether the pointer is on the item or beside it (#3017): the text on
 * a see-through Background has to follow what shows through it. The theme's stylesheet says when.
 */
export const ROUND_HOVERED_VARIANT = "wf-round-hovered";

/**
 * The classes' variants for while only some of what's round an item is hovered (#3078): the outermost
 * one that has a colour for it, or the outermost two, and not the others. The stylesheet has them
 * before {@link ROUND_HOVERED_VARIANT}. With more than three round it, the last counts for the rest.
 */
export const PARTLY_HOVERED_VARIANTS = ["wf-partly-hovered-1", "wf-partly-hovered-2"] as const;

/**
 * The class on a button that isn't on one of the page's surfaces (#2979): an outlined one is drawn in
 * the colour of the text around it, `--wf-ink`, and when hovered is filled with it, its label in
 * `--wf-paper`. `useOnGround` gives it, and the theme's stylesheet
 * says how, as only the theme knows whether its main buttons are outlined.
 */
export const ON_GROUND_CLASS = "wf-on-ground";

/**
 * The class of what the keyboard can be on and has the site's ring round it then (#3087), beside what
 * has it by daisyUI's own: every button, field and question. The theme's stylesheet draws it
 * (`RING_RULES`).
 */
export const RING_CLASS = "wf-ring";

/** The class of a link round one picture, which has the ring inside the picture's edge (#3087). */
export const RING_INSIDE_CLASS = "wf-ring-inside";

/**
 * The class on a filled button that isn't on one of the page's surfaces (#3015): where its fill looks
 * like what it's on, its border is in the colour of its words. `--wf-edge` names the two (`edgeName`),
 * and the theme's stylesheet says whether they look the same.
 */
export const EDGE_CLASS = "wf-edge";

/**
 * The class that gives a card in a *Reversed* section the page's own palette (#1592), as
 * `data-theme` gives one on the page the reversed palette ({@link INVERSE_THEME}): its colours
 * only. The theme's own name wouldn't do: it sets a hover's speed and easing back too.
 */
export const PAGE_PALETTE_CLASS = "wf-page-palette";

/** The class on running text whose bulleted lists have ticks for bullets (#1589, `useMark`). */
export const TICKS_CLASS = "wf-ticks";

/**
 * The class on a row of plans that draws a single one as wide as the section (#1589), its details
 * (`site-pricing-details`) beside the rest of it.
 */
export const ONE_PLAN_CLASS = "wf-one-plan";

/** The class on testimonials laid out as a wall (#1601): in columns, each at its own height. */
export const WALL_CLASS = "wf-wall";

/**
 * The class on a strip of pictures that scrolls sideways (#1667): as wide as makes `--wf-across` of
 * them, `--wf-gap` steps apart, fill it with a quarter of the next, or all of it where they all fit.
 */
export const PICTURE_STRIP_CLASS = "wf-picture-strip";

/**
 * The class on a strip that runs sideways by itself (#2093, #1573): a Logos section's Strip and
 * Scrolling text. The theme's CSS draws it standing still, and in one line while its script runs it.
 */
export const MOVING_STRIP_CLASS = "wf-moving-strip";

/**
 * The classes on a list of rows (#1635), each with a picture beside its text, that puts every other
 * picture on the right: the second and on, or, with the second class, the first and on. The theme's
 * stylesheet counts them.
 */
export const PICTURE_ROWS_CLASS = "wf-picture-rows";
export const PICTURE_ROWS_RIGHT_CLASS = "wf-picture-rows-right";

/** The class on each row that shows a picture (#1635): a row without one isn't counted. */
export const PICTURE_ROW_CLASS = "wf-picture-row";

/** The class on a row that shows a place for its picture instead (#1635): the canvas's only. */
export const PICTURE_PLACE_CLASS = "wf-picture-place";

/**
 * The class of a *Not published* element's badge on the canvas (#1512). Canvas chrome only: the
 * pipeline's tests check no page it builds, an export or a picture, ever has it (#2592).
 */
export const UNPUBLISHED_BADGE_CLASS = "wf-unpublished";

/**
 * How much the site moves (MO-1, 5.44): its sections move in as visitors scroll to them, Subtle
 * fading and Lively sliding up, unless a section says otherwise. Off moves nothing.
 */
export const THEME_ANIMATIONS = ["off", "subtle", "lively"] as const;
export type ThemeAnimations = (typeof THEME_ANIMATIONS)[number];

/** The longest name one of the person's own themes may have (2.23). */
export const THEME_NAME_MAX = 60;

/** See {@link themeTokensSchema}. */
export const themeTokensSchema = z.strictObject({
  /** The preset the theme started from ("light"): the name it is listed under. */
  preset: z
    .string()
    .max(40)
    .regex(/^[a-z][a-z0-9-]*$/),
  /** Whether the page is light or dark: how the browser draws scrollbars and form controls. */
  scheme: z.enum(["light", "dark"]),
  /** Every colour role, for the page. */
  colors: z.record(colorRoleSchema, oklchSchema),
  /**
   * Every colour role again, for sections that invert the page (2.4): dark ones on a light theme,
   * light ones on a dark theme. A theme without them (every migrated site) inverts with `neutral`
   * as the surface and `neutral-content` as the text, its other colours as they are.
   */
  inverse: z.record(colorRoleSchema, oklchSchema).optional(),
  /**
   * The person's own colours (TC-1a, #1217), beside the roles: a colour reference names one by its
   * id (`own-<id>`), with shades and opacity as for the colour roles, and one change to it reaches
   * every place it's used. Reversed sections work out a value of their own from each. A theme
   * without them has none; a site from before format 17 gets an empty list.
   */
  ownColors: z
    .array(ownColorSchema)
    .max(OWN_COLORS_MAX)
    .refine((colors) => new Set(colors.map(({ id }) => id)).size === colors.length, {
      error: "Two of your colours have the same id",
    })
    .optional(),
  /**
   * Headings', body text's and the accent's fonts (3.22, PF-5). An element or a section's title can
   * take any of the three (`lookFont`); none takes the accent until someone picks it.
   */
  fonts: z.strictObject({ heading: fontRefSchema, body: fontRefSchema, accent: fontRefSchema }),
  /** Corners: of boxes (cards), fields (inputs, buttons) and selectors (checkboxes, badges). */
  radius: z.strictObject({ box: radiusSchema, field: radiusSchema, selector: radiusSchema }),
  /** How wide borders are: 1 or 2 pixels. */
  border: z.enum(["thin", "thick"]),
  /** daisyUI's depth (a slight 3D look on buttons and fields) and noise (a grain on surfaces). */
  effects: z.strictObject({ depth: z.boolean(), noise: z.boolean() }),
  /** How much room there is around and between things. */
  spacing: z.enum(["compact", "normal", "roomy"]),
  /** The type scale: each text style's size, weight and line height. */
  typeScale: z.record(z.enum(TEXT_STYLES), textStepSchema),
  /**
   * Links in text: always underlined, or on hover (and keyboard focus) only, in the main colour
   * then. A site from before #427 may say "never", which became the same as "hover" when links
   * were always underlined on hover and focus (WCAG 1.4.1, #426): it reads as "hover".
   */
  links: z.strictObject({
    underline: z.preprocess(
      (value) => (value === "never" ? "hover" : value),
      z.enum(LINK_UNDERLINES),
    ),
  }),
  buttons: z.strictObject({
    shape: z.enum(["square", "rounded", "pill"]),
    size: z.enum(["s", "m", "l"]),
    style: z.enum(["filled", "outline", "ghost"]),
  }),
  /** The shadow scale: how strong shadows are, if any, or hard: solid, with no blur (#1570). */
  shadow: z.enum(["none", "soft", "strong", "hard"]),
  /** Headings' case and letter spacing (2.13d). */
  headings: z.strictObject({
    case: z.enum(HEADING_CASES),
    tracking: z.enum(HEADING_TRACKINGS),
  }),
  /** How cards look (2.13d). */
  cards: z.strictObject({ style: z.enum(CARD_STYLES) }),
  /** The corners of photos (2.13d). */
  images: z.strictObject({ corners: z.enum(IMAGE_CORNERS) }),
  /**
   * Each kind's look (3.12, CT-1): the Appearance values every Button, Hero or Call to action takes
   * for the fields it doesn't set itself. None for a kind that draws itself as it is. A theme
   * switch brings the new theme's looks with it.
   */
  looks: looksSchema.optional(),
  /** How a page's sections follow one another (2.13d). */
  sections: z.strictObject({ rhythm: z.enum(SECTION_RHYTHMS) }),
  /**
   * Animations for the whole site (MO-1, 5.44): every section without an entrance of its own moves
   * in as the theme says. Absent, as on every site from before format 25, is Off. It is the site's,
   * not the theme's look: switching theme keeps it.
   */
  animations: z.enum(THEME_ANIMATIONS).optional(),
  /**
   * The person's own theme (2.23, PH2-17): its id in their My themes and its name. A theme without
   * it is a built-in one, which is read-only: the first change to it makes it the person's own.
   * The site keeps its own copy either way, so it opens the same on any computer.
   */
  own: z
    .strictObject({
      id: themeIdSchema,
      name: z.string().trim().min(1).max(THEME_NAME_MAX),
    })
    .optional(),
});

/** The site's theme tokens; see {@link themeTokensSchema}. */
export type ThemeTokens = z.infer<typeof themeTokensSchema>;

/** A copy of `theme` that shares nothing with it. */
export const copyTheme = (theme: ThemeTokens): ThemeTokens =>
  JSON.parse(JSON.stringify(theme)) as ThemeTokens;

/** `value`, with it and everything in it frozen: shared defaults can't be changed by mistake. */
function frozen<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const inner of Object.values(value)) frozen(inner);
    Object.freeze(value);
  }
  return value;
}

/**
 * The tokens a new site starts with: the "light" preset, whose colours are daisyUI's light
 * theme's, so a site looks as it did when its theme was daisyUI's own, and its dark sections
 * daisyUI's dark theme's. A few are adjusted so every pair of colours the components use passes
 * WCAG AA (#312): the light secondary and accent are darker (the accent with light text), and in
 * the dark colours primary is lighter and less vivid (#2879) and secondary a little lighter, both
 * with dark text. Each keeps its hue, and all but that primary their chroma.
 *
 * A site keeps its own copy of its theme, so a change here reaches new sites only. Frozen: copy it
 * to change it ({@link copyTheme}).
 */
export const DEFAULT_THEME: ThemeTokens = frozen({
  preset: "light",
  scheme: "light",
  colors: {
    "base-100": { l: 1, c: 0, h: 0 },
    "base-200": { l: 0.98, c: 0, h: 0 },
    "base-300": { l: 0.95, c: 0, h: 0 },
    "base-content": { l: 0.21, c: 0.006, h: 285.885 },
    primary: { l: 0.45, c: 0.24, h: 277.023 },
    "primary-content": { l: 0.93, c: 0.034, h: 272.788 },
    secondary: { l: 0.53, c: 0.241, h: 354.308 },
    "secondary-content": { l: 0.94, c: 0.028, h: 342.258 },
    accent: { l: 0.5, c: 0.152, h: 181.912 },
    "accent-content": { l: 0.98, c: 0.063, h: 188.416 },
    neutral: { l: 0.14, c: 0.005, h: 285.823 },
    "neutral-content": { l: 0.92, c: 0.004, h: 286.32 },
    info: { l: 0.74, c: 0.16, h: 232.661 },
    "info-content": { l: 0.29, c: 0.066, h: 243.157 },
    success: { l: 0.76, c: 0.177, h: 163.223 },
    "success-content": { l: 0.37, c: 0.077, h: 168.94 },
    warning: { l: 0.82, c: 0.189, h: 84.429 },
    "warning-content": { l: 0.41, c: 0.112, h: 45.904 },
    error: { l: 0.71, c: 0.194, h: 13.428 },
    "error-content": { l: 0.27, c: 0.105, h: 12.094 },
  },
  inverse: {
    "base-100": { l: 0.2533, c: 0.016, h: 252.42 },
    "base-200": { l: 0.2326, c: 0.014, h: 253.1 },
    "base-300": { l: 0.2115, c: 0.012, h: 254.09 },
    "base-content": { l: 0.97807, c: 0.029, h: 256.847 },
    // Light enough to read on all three surfaces (4.5:1), and dark enough to stand apart from the
    // text (3:1), as links underlined on hover only must. Its text also reads on a hovered button.
    primary: { l: 0.655, c: 0.18, h: 277.117 },
    "primary-content": { l: 0.18, c: 0.02, h: 272.314 },
    secondary: { l: 0.67, c: 0.241, h: 354.308 },
    "secondary-content": { l: 0.25, c: 0.028, h: 342.258 },
    accent: { l: 0.77, c: 0.152, h: 181.912 },
    "accent-content": { l: 0.38, c: 0.063, h: 188.416 },
    neutral: { l: 0.14, c: 0.005, h: 285.823 },
    "neutral-content": { l: 0.92, c: 0.004, h: 286.32 },
    info: { l: 0.74, c: 0.16, h: 232.661 },
    "info-content": { l: 0.29, c: 0.066, h: 243.157 },
    success: { l: 0.76, c: 0.177, h: 163.223 },
    "success-content": { l: 0.37, c: 0.077, h: 168.94 },
    warning: { l: 0.82, c: 0.189, h: 84.429 },
    "warning-content": { l: 0.41, c: 0.112, h: 45.904 },
    error: { l: 0.71, c: 0.194, h: 13.428 },
    "error-content": { l: 0.27, c: 0.105, h: 12.094 },
  },
  fonts: {
    heading: { family: "Inter", fallback: "sans-serif" },
    body: { family: "Inter", fallback: "sans-serif" },
    accent: { family: "Inter", fallback: "sans-serif" },
  },
  radius: { box: "m", field: "s", selector: "m" },
  border: "thin",
  effects: { depth: true, noise: false },
  spacing: "normal",
  typeScale: {
    h1: { size: "5xl", weight: 700, leading: "tight" },
    h2: { size: "3xl", weight: 700, leading: "tight" },
    h3: { size: "xl", weight: 600, leading: "tight" },
    h4: { size: "lg", weight: 600, leading: "normal" },
    h5: { size: "base", weight: 600, leading: "normal" },
    h6: { size: "sm", weight: 600, leading: "normal" },
    body: { size: "lg", weight: 400, leading: "relaxed" },
    small: { size: "sm", weight: 400, leading: "normal" },
  },
  links: { underline: "always" },
  buttons: { shape: "rounded", size: "m", style: "filled" },
  shadow: "soft",
  headings: { case: "normal", tracking: "normal" },
  cards: { style: "flat" },
  images: { corners: "rounded" },
  sections: { rhythm: "plain" },
});
