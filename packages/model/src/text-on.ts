import { type ColorRef, formatColorRef, parseColorRef } from "./color-ref.js";

// The text's colour where the theme has none of its own to give (#2974, #3017): on a shade, one of the
// person's own colours, another colour, a gradient, or anything see-through. It's worked out from the
// theme where the theme's CSS is written (`textOnGround` in `@webforge/themes`), so a component gives
// only the name of what the text is on.

/**
 * The least opacity, in percent, at which a Background decides its text's colour. Below it, what
 * shows through decides more: Brand at 50% on the page is a pale tint, on which the page's text
 * reads and Brand's doesn't. Measured on every curated theme (#2974).
 */
const FOLLOWED_FROM = 70;

/** Whether `colour` is too see-through to decide its text's colour. */
export const isFaint = (colour: ColorRef): boolean => (colour.opacity ?? 100) < FOLLOWED_FROM;

/** What each name starts with. No theme colour does, so a name is never a colour ref too. */
const PREFIX = "on-";
/** Between a name's parts: no colour ref has two dashes together. */
const BETWEEN = "--";
/** Before what shows through a see-through colour. */
const OVER = "over";
/** Before the role the text has unless that can't be read there. */
const FROM = "from";
/** The page's colour in a section, which the theme may stripe; and the other palette's page. */
const [SECTION, OTHER] = ["section", "other"];
/** Further down than any page nests; a person can type a name, so there's an end to it. */
const MOST_LAYERS = 12;

/** `ref` as a part of a name: a hex without its brackets and hash, an opacity as `o80`. */
function partOf(ref: string): string | undefined {
  const colour = parseColorRef(ref);
  if (colour === undefined) return undefined;
  const { base, shade, opacity } = colour;
  const solid =
    "hex" in base
      ? base.hex.slice(1)
      : formatColorRef({ base, ...(shade === undefined ? {} : { shade }) });
  return opacity === undefined ? solid : `${solid}-o${opacity}`;
}

/** The colour ref a part of a name is, whatever it's of: {@link parseTextOn} checks the whole. */
const refOf = (part: string): string => {
  const [, solid = part, opacity] = /^(.*?)(?:-o(\d+))?$/.exec(part) ?? [];
  const ref = /^[0-9a-f]{6}$/.test(solid) ? `[#${solid}]` : solid;
  return opacity === undefined ? ref : `${ref}/${opacity}`;
};

const isSeeThrough = (ref: string | undefined) =>
  ref !== undefined && parseColorRef(ref)?.opacity !== undefined;

/** The parts of `ground`'s name; `undefined` where what's seen there can't be known. */
function partsOf(ground: Ground): readonly string[] | undefined {
  const { on, to, from, behind, surface } = ground;
  if (surface === "section" || surface === "stripe") return [SECTION];
  if (surface !== undefined) return undefined;
  const colours = [on, ...(to === undefined ? [] : [to])].flatMap((ref) => partOf(ref) ?? []);
  if (colours.length !== (to === undefined ? 1 : 2)) return undefined;
  if (from !== undefined && !isRole(from)) return undefined;
  const own = [...colours, ...(from === undefined ? [] : [FROM, from])];
  if (!isSeeThrough(on) && !isSeeThrough(to)) return own;
  if (behind === undefined || behind === "picture") return undefined;
  const under = behind === "otherPalette" ? [OTHER] : partsOf(behind);
  return under === undefined ? undefined : [...own, OVER, ...under];
}

/**
 * The name of the text's colour on `ground`: each colour seen there, the nearest first, and the text
 * it has if that can be read. `on-primary-300`, `on-1f6feb`, `on-primary--accent` (a gradient),
 * `on-accent-800-o80--from--base-content--over--section`. `undefined` where a picture shows through,
 * or another colour that can't be known; and for what no name is read back as: a `from` that isn't a
 * role alone, or more layers than a page has.
 */
export function textOnName(ground: Ground): string | undefined {
  const parts = namedParts(ground);
  return parts === undefined ? undefined : `${PREFIX}${parts.join(BETWEEN)}`;
}

/** The parts of `ground`'s name, where it's a colour someone chose and has no more than most layers. */
function namedParts(ground: Ground): readonly string[] | undefined {
  const parts = ground.surface === undefined ? partsOf(ground) : undefined;
  const layers = parts?.filter((part) => part === OVER).length ?? 0;
  return layers < MOST_LAYERS ? parts : undefined;
}

/** The custom property the theme's CSS gives the colour called `name` in: `--wf-on-primary-300`. */
export const textOnVariable = (name: string): string => `--wf-${name}`;

/** The colour the theme pairs with the text `role`: `base-100` for its Text, `primary` for Brand's. */
export function groundPairedWith(role: string): string | undefined {
  if (role === "base-content") return "base-100";
  return role.endsWith("-content") ? role.slice(0, -"-content".length) : undefined;
}

/** What {@link labelOnName}'s names start with. */
const LABEL = "label-";

/**
 * The name of the colour that reads on a fill in the text's colour called `name`: a hovered outlined
 * button's label, where what the text is on is see-through and so no colour a component can name.
 */
export const labelOnName = (name: string): string => `${LABEL}${name}`;

/** The name of the text a {@link labelOnName} is for, or `undefined` for any other name. */
export const labelledText = (name: string): string | undefined =>
  name.startsWith(LABEL) ? name.slice(LABEL.length) : undefined;

/** What {@link edgeName}'s names start with. */
const EDGE = "edge-";
/** Between a button's fill and what it's on. */
const AT = "at";
/** The fill of the theme's main buttons, which a theme may outline: only it knows whether they have one. */
export const MAIN_FILL = "main";

/** What a button is filled with: its own colours, or {@link MAIN_FILL}. */
export type ButtonFill = Ground | typeof MAIN_FILL;

/**
 * The name of a filled button's edge on `ground` (#3015): its fill, then what it's on, as
 * {@link textOnName} writes each. `edge-main--at--primary`, `edge-secondary--at--primary--accent`. The
 * theme's CSS says whether the two look the same (`looksSame` in `@webforge/themes`). `undefined`
 * where either can't be known.
 */
export function edgeName(fill: ButtonFill, ground: Ground): string | undefined {
  const filled = fill === MAIN_FILL ? [MAIN_FILL] : namedParts(coloursOf(fill));
  const under = namedParts(coloursOf(ground));
  if (filled === undefined || under === undefined) return undefined;
  return `${EDGE}${[...filled, AT, ...under].join(BETWEEN)}`;
}

/** `ground` without the text on it, which has no part in how it looks. */
const coloursOf = ({ on, to, behind, surface }: Ground): Ground => ({
  on,
  ...(to === undefined ? {} : { to }),
  ...(behind === undefined
    ? {}
    : { behind: typeof behind === "object" ? coloursOf(behind) : behind }),
  ...(surface === undefined ? {} : { surface }),
});

/** What an {@link edgeName} is for, or `undefined` for any other name, as {@link parseTextOn} has it. */
export function parseEdge(
  name: string,
): { readonly fill: ButtonFill; readonly ground: Ground } | undefined {
  if (!name.startsWith(EDGE)) return undefined;
  const parts = name.slice(EDGE.length).split(BETWEEN);
  const at = parts.indexOf(AT);
  const filled = parts.slice(0, at);
  const fill = filled.length === 1 && filled[0] === MAIN_FILL ? MAIN_FILL : groundOfParts(filled);
  const ground = groundOfParts(parts.slice(at + 1));
  if (at < 0 || fill === undefined || ground === undefined) return undefined;
  return edgeName(fill, ground) === name ? { fill, ground } : undefined;
}

/** The ground `parts` name, or `undefined` for parts no name has. */
function groundOfParts(parts: readonly string[]): Ground | undefined {
  let under: Ground["behind"] | undefined;
  const layers: string[][] = [[]];
  for (const part of parts) {
    if (part === OVER) layers.push([]);
    else layers.at(-1)?.push(part);
  }
  if (layers.length > MOST_LAYERS) return undefined;
  for (const layer of layers.toReversed()) {
    if (layer.length === 1 && layer[0] === SECTION) {
      under = { on: "base-100", surface: "section" };
      continue;
    }
    if (layer.length === 1 && layer[0] === OTHER) {
      under = "otherPalette";
      continue;
    }
    const at = layer.indexOf(FROM);
    const [on, to, ...more] = at < 0 ? layer : layer.slice(0, at);
    const [from, ...rest] = at < 0 ? [] : layer.slice(at + 1);
    if (on === undefined || more.length > 0 || rest.length > 0) return undefined;
    if (from !== undefined && !isRole(from)) return undefined;
    under = {
      on: refOf(on),
      ...(to === undefined ? {} : { to: refOf(to) }),
      ...(from === undefined ? {} : { from }),
      ...(under === undefined ? {} : { behind: under }),
    };
  }
  return typeof under === "object" ? under : undefined;
}

/** Whether `ref` is a role alone: with a shade or an opacity it's no text the theme pairs. */
const isRole = (ref: string) => {
  const colour = parseColorRef(ref);
  return colour !== undefined && "role" in colour.base && colour.base.role === ref;
};

/**
 * The ground a name of {@link textOnName}'s is for, or `undefined` for any other text: a person can
 * type one in the site's own stylesheet, so nothing but a colour gets through.
 */
export function parseTextOn(name: string): Ground | undefined {
  if (!name.startsWith(PREFIX)) return undefined;
  const ground = groundOfParts(name.slice(PREFIX.length).split(BETWEEN));
  // Written another way (a hex in its brackets, an opacity over nothing), it isn't one the app gives.
  return ground !== undefined && textOnName(ground) === name ? ground : undefined;
}

/**
 * The names of {@link textOnName}'s, {@link labelOnName}'s and {@link edgeName}'s whose variables
 * `texts` (classes, or CSS) use, once each, sorted.
 */
export function textOnNamesIn(texts: Iterable<string>): string[] {
  const names = new Set<string>();
  for (const text of texts) {
    for (const [, name = ""] of text.matchAll(/--wf-((?:(?:label-)?on|edge)-[\w-]+)/g)) {
      const known = parseTextOn(labelledText(name) ?? name) ?? parseEdge(name);
      if (known !== undefined) names.add(name);
    }
  }
  return [...names].sort();
}

/**
 * What's behind something: a colour, and what shows through it (#2979). Followed to the end, it's
 * every colour that is seen there, the nearest first.
 */
export type Ground = {
  /** Its colour ref: `primary`, `primary/50`, or the colour a gradient starts with. */
  readonly on: string;
  /** The colour a gradient ends with. */
  readonly to?: string;
  /**
   * What shows through it, where it isn't solid: another ground; `otherPalette`, the page in its own
   * colours, behind a section in the other ones; or a `picture`, whose colours can't be known.
   */
  readonly behind?: Ground | "otherPalette" | "picture";
  /**
   * Which of the page's surfaces the theme gives it, where only the theme's stylesheet knows: a
   * `card` in its card style, or the page's colour in a `section`, which it may `stripe` where that
   * is an even one; a card in one is a `stripedCard`. What draws a section doesn't know which it is.
   */
  readonly surface?: "section" | "stripe" | "card" | "stripedCard";
  /**
   * The role its text has if that can be read on it, where the theme's CSS works the text out. None
   * where that's the text of what's behind it.
   */
  readonly from?: string;
};

/** The text around an item and what's behind it, at rest or hovered (#2979). */
export type TextOn = Ground & {
  /**
   * The text's colour as it's drawn, a chosen one included: a colour ref (`primary-content`), or the
   * name of one the theme's CSS works out (`on-primary-300`, `textOnName`).
   */
  readonly text: string;
  /** Whose the ground is: the section's frame's, its picture's overlay's, or a Background's. */
  readonly by: "frame" | "picture" | "background";
};
