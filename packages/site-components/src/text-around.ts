import {
  type Breakpoint,
  type ColorRef,
  type ColorRole,
  type Ground,
  type NodeDoc,
  parseColorRef,
  type TextOn,
  textOnName,
  textOnVariable,
} from "@webforge/model";
import {
  backgroundColourOn,
  gradientEndsOn,
  hoverColourOn,
  textColourOn,
} from "./background-values.js";
import { FOOTER_COLUMN } from "./hidden-fields.js";
import { overlayOf } from "./overlay.js";
import { type Box, ownSurfaceOf, type SurfaceFacts } from "./own-surface.js";
import { coversBackground, drawsPictureBehind, picturePastEdges } from "./picture-behind.js";
import { DEVICES } from "./responsive-classes.js";

// The one answer to what is behind a text, a button or an icon, and what colour the text is there
// (#3026, ADR 0031), by name: only the theme knows what the names look like (`groundColours` in
// `@webforge/themes`). A level at a time, from the section down: what draws a page takes each step
// as it draws ({@link textInside}), and the Edit panel and Site Check take the same ones down to the
// element they ask about ({@link textDownTo}). No React in it, as Site Check runs in main.

/**
 * The colour of the text somewhere on a page, on one device:
 * - `page`: the page's own (`base-content`);
 * - `set`: another, which a section's frame or its picture's overlay gives it;
 * - `background`: another, which goes with a Background someone chose.
 */
type TextColour = "page" | "set" | "background";

/** What the text around an item is on one device: its colour, and whether someone chose it. */
export type TextAround = {
  /** The colour, counting the one when hovered all the time, as a box has to allow for both. */
  readonly colour: TextColour;
  /** A Text colour was chosen there, which outranks {@link colour}: what's beneath it, if not. */
  readonly chosen: boolean;
  /**
   * The text's colour without the ones the theme's CSS works out, as a colour ref: what it is on a
   * see-through colour the theme pairs no text with.
   */
  readonly under: string;
  readonly rest: TextOn;
  /** With the pointer on the item, and so on what's round it too. */
  readonly hovered: TextOn;
};

/** {@link TextAround} on each device. */
export type TextsAround = Readonly<Record<Breakpoint, TextAround>>;

/** The same on every device. */
export const onEveryDevice = (around: TextAround): TextsAround => ({
  mobile: around,
  tablet: around,
  desktop: around,
});

/** The text a section's frame, or its picture's overlay, gives what's in it. */
export const givenText = (rest: TextOn, hovered = rest): TextAround => ({
  colour: rest.text === "base-content" ? "page" : "set",
  chosen: false,
  under: rest.text,
  rest,
  hovered,
});

/** The page's own text, on the page. */
const ON_PAGE = givenText({ text: "base-content", on: "base-100", by: "frame" });
export const PAGE_TEXT: TextsAround = onEveryDevice(ON_PAGE);

/** What's behind a section in the page's own colours: the page. */
const PAGE_GROUND: Ground = { on: "base-100" };

/** What's behind the section with `values`, which its own Background covers with its frame's colour. */
const behindSection = (values: Values): NonNullable<Ground["behind"]> =>
  values.colors === "inverse" ? "otherPalette" : PAGE_GROUND;

/** The ground `colours`, one or a gradient's two, make over `behind`. */
function groundOf(
  [on, to]: readonly [string, (string | undefined)?],
  behind: Ground["behind"],
): Ground {
  const solid = [on, to].every(
    (colour) => colour === undefined || parseColorRef(colour)?.opacity === undefined,
  );
  return {
    on,
    ...(to === undefined ? {} : { to }),
    ...(solid || behind === undefined ? {} : { behind }),
  };
}

/**
 * The text colour the theme pairs with each colour, which it promises can be read on it
 * (`themes.test.ts` checks every curated theme). A colour that isn't here has none.
 */
const PAIRED: Readonly<Partial<Record<ColorRole, ColorRole>>> = {
  "base-100": "base-content",
  "base-200": "base-content",
  "base-300": "base-content",
  primary: "primary-content",
  secondary: "secondary-content",
  accent: "accent-content",
  neutral: "neutral-content",
  info: "info-content",
  success: "success-content",
  warning: "warning-content",
  error: "error-content",
};

/**
 * The least opacity, in percent, at which a Background decides its text's colour. Below it, what
 * shows through decides more: Brand at 50% on the page is a pale tint, on which the page's text
 * reads and Brand's doesn't. Measured on every curated theme (#2974).
 */
const FOLLOWED_FROM = 70;

/**
 * What a colour asks of the text on it: the role the theme pairs with it; the name of the one its
 * CSS works out; `seeThrough`, for a colour with no pair that isn't solid; or `faint`, too
 * see-through to decide.
 */
export type Asks =
  | { readonly role: ColorRole }
  | { readonly name: string }
  | "seeThrough"
  | "faint";

/** Whether `colour` is too see-through to decide its text's colour. */
export const isFaint = (colour: ColorRef) => (colour.opacity ?? 100) < FOLLOWED_FROM;

/** What colour ref `ref` asks of the text on it, or `undefined` for no colour. */
export function askedBy(ref: string | undefined): Asks | undefined {
  const colour = ref === undefined ? undefined : parseColorRef(ref);
  if (colour === undefined) return undefined;
  if (isFaint(colour)) return "faint";
  const paired =
    "role" in colour.base && colour.shade === undefined ? PAIRED[colour.base.role] : undefined;
  if (paired !== undefined) return { role: paired };
  return colour.opacity === undefined ? { name: textOnName([colour]) } : "seeThrough";
}

export type Values = Readonly<Record<string, unknown>>;

/** What an item's Background on `device`, or its gradient, drawn over it, asks of its text. */
export function askedAtRest(values: Values, device: Breakpoint): Asks | undefined {
  const ends = gradientEndsOn(values, device);
  const colours = ends?.flatMap((end) => parseColorRef(end) ?? []) ?? [];
  // One see-through end shows the Background under it, which then decides as it would alone.
  if (colours.length > 0 && !colours.some(isFaint)) {
    const solid = colours.every(({ opacity }) => opacity === undefined);
    return solid ? { name: textOnName(colours) } : "seeThrough";
  }
  return askedBy(backgroundColourOn(values, device));
}

/**
 * The ground an item's own Background and gradient make on `device`, over `behind`; `undefined`
 * for neither. A gradient alone is drawn over `round`, the item's own colour or what's round it.
 */
function groundAtRest(
  values: Values,
  device: Breakpoint,
  behind: Ground["behind"],
  round: Ground,
): Ground | undefined {
  const background = backgroundColourOn(values, device);
  const own = background === undefined ? undefined : groundOf([background], behind);
  const [from, to] = gradientEndsOn(values, device) ?? [];
  return from === undefined ? own : groundOf([from, to], own ?? round);
}

/** The ground alone of a text. */
const groundUnder = ({ text: _text, by: _by, ...ground }: TextOn): Ground => ground;

/** What an item draws its text in on one device, and what's in it finds around it. */
type Drawn = {
  /** Its text's class at rest, "" for none. */
  readonly rest: string;
  /** Its text's class when hovered, "" for none. */
  readonly hovered: string;
  /** The text in it. */
  readonly inside: TextAround;
};

/** A colour of text, and which kind it is. */
type Ink = { readonly text: string; readonly colour: TextColour };

/**
 * The text on a colour that asks `asks`, where the text round it is `colour`; `undefined` where it
 * keeps that one. On a see-through colour with no pair, it goes back from a Background's.
 */
export function inkOf(asks: Asks | undefined, colour: TextColour, under: string): Ink | undefined {
  if (asks === undefined || asks === "faint") return undefined;
  if (asks === "seeThrough") {
    if (colour !== "background") return undefined;
    return { text: under, colour: under === "base-content" ? "page" : "set" };
  }
  if ("name" in asks) return { text: asks.name, colour: "background" };
  return { text: asks.role, colour: asks.role === "base-content" ? "page" : "background" };
}

/** Whether `asks` is a role: the text's colour is the theme's, or the page's again inside it. */
const isPaired = (asks: Asks | undefined) => typeof asks === "object" && "role" in asks;

/** The class for `text`, a role or a {@link textOnName}, without its mark. */
const textClass = (text: string) =>
  text.startsWith("on-") ? `text-(${textOnVariable(text)})` : `text-${text}`;

/** The one of two colours that is further from the page's: a box in it has to allow for either. */
const further = (one: TextColour, other: TextColour): TextColour =>
  one === "background" || other === "background"
    ? "background"
    : one === "set" || other === "set"
      ? "set"
      : "page";

/**
 * What an item with `values` draws its text in on `device`, with `around` it. `behind` is what its
 * own Background shows where it's see-through, when that isn't what `around` says it's on: a
 * section's covers its frame's colour.
 */
export function drawnOn(
  values: Values,
  around: TextAround,
  device: Breakpoint,
  behind?: Ground["behind"],
): Drawn {
  const asked = askedAtRest(values, device);
  const rest = inkOf(asked, around.colour, around.under);
  const atRest = rest?.colour ?? around.colour;
  const hoverOn = hoverColourOn(values, device);
  const hoverAsks = askedBy(hoverOn);
  const under = isPaired(asked) ? "base-content" : around.under;
  const hovered = inkOf(hoverAsks, atRest, under);
  // Hovered, a faint colour shows what's behind the item, not its own Background: the text goes
  // back to the colour around it.
  const back = hoverAsks === "faint" && rest !== undefined;
  const whenHovered = hovered?.colour ?? (back ? around.colour : atRest);
  const own = textColourOn(values, device);
  const chosen = around.chosen || own !== undefined;
  /** What's in it finds: its own colours, else what's round it in the same state. */
  const told = (round: TextOn, ink: Ink | undefined, ground: Ground | undefined): TextOn => {
    const text = own ?? (around.chosen ? round.text : (ink?.text ?? round.text));
    return ground === undefined ? { ...round, text } : { text, ...ground, by: "background" };
  };
  const atRestOver = (round: Ground) => groundAtRest(values, device, behind ?? round, round);
  const [restRound, hoveredRound] = [groundUnder(around.rest), groundUnder(around.hovered)];
  return {
    rest: chosen || rest === undefined ? "" : `${textClass(rest.text)}!`,
    hovered: chosen
      ? ""
      : hovered !== undefined
        ? `hover:${textClass(hovered.text)}!`
        : back
          ? "hover:text-inherit!"
          : "",
    inside: {
      colour: further(atRest, whenHovered),
      chosen,
      under: isPaired(hoverAsks) ? "base-content" : under,
      rest: told(around.rest, rest, atRestOver(restRound)),
      hovered: told(
        around.hovered,
        hovered ?? (back ? undefined : rest),
        // It takes the place of the Background and the gradient.
        hoverOn === undefined
          ? atRestOver(hoveredRound)
          : groundOf([hoverOn], behind ?? hoveredRound),
      ),
    },
  };
}

/**
 * The text around what an element with `values` holds, from what's `around` the element: its own
 * Text colour and Background taken in.
 */
export function textInside(values: Values, around: TextsAround): TextsAround {
  return eachDevice((device) => drawnOn(values, around[device], device).inside);
}

/** What `on` gives for each device. */
export const eachDevice = (on: (device: Breakpoint) => TextAround): TextsAround => ({
  mobile: on("mobile"),
  tablet: on("tablet"),
  desktop: on("desktop"),
});

/** What a section's frame fills it with, and the text colour it sets, for a layout: roles. */
type SectionFrame = {
  readonly ground?: string | undefined;
  readonly text?: string | undefined;
};

/** What the functions here read of a component, as the library or the catalogue has it. */
type Drawing = Parameters<typeof coversBackground>[0];

/** Where in a section a text is, for {@link textInSection}. */
type SectionPlace = {
  /**
   * At its top edge, where a Header joined to it is: a picture set in from the edges isn't behind
   * that, but the section's own ground (#1588).
   */
  readonly atEdge?: boolean;
  /** An even one of its page's, which the theme may stripe. */
  readonly even?: boolean;
};

/**
 * The text straight in a section of `component` with `values` (its defaults in them) on `device`,
 * and what's behind it: its frame's (`frame`), its own Background and Text colour, or its picture
 * and the overlay on it. What draws a section and what measures one both start here.
 *
 * An overlay is as see-through as it is: over a picture, whose colours can't be known, or in the
 * layout for a picture without one (a Hero's), over the section's own Background. A layout's dark
 * band keeps its text's colour over a picture, whatever the overlay's.
 */
export function textInSection(
  component: Drawing,
  values: Values,
  frame: SectionFrame,
  device: Breakpoint,
  { atEdge = false, even = false }: SectionPlace = {},
): TextAround {
  const picture = drawsPictureBehind(component, values);
  const inset = picture && !picturePastEdges(component, values);
  const covered = coversBackground(component, values) && !(atEdge && inset);
  const neutral = overlayOf(values).color === "neutral";
  const text = frame.text ?? (covered && picture && neutral ? "neutral-content" : "base-content");
  const behind = behindSection(values);
  const own = frame.ground ?? "base-100";
  const striped = even && own === "base-100" && values.colors !== "inverse";
  const framed: Ground = { on: own, ...(striped ? { surface: "stripe" } : {}) };
  if (!covered) {
    return drawnOn(values, givenText({ text, ...framed, by: "frame" }), device, behind).inside;
  }
  const under = picture ? "picture" : (groundAtRest(values, device, behind, framed) ?? framed);
  const hover = picture ? undefined : hoverColourOn(values, device);
  const over = (ground: Ground | "picture"): TextOn => ({
    text,
    ...overlaid(values, ground),
    by: "picture",
  });
  const given = givenText(
    over(under),
    over(hover === undefined ? under : groundOf([hover], behind)),
  );
  // Its Background is under the overlay, so only a Text colour is left to take in.
  return drawnOn({ ...values, ...NO_BACKGROUND }, given, device).inside;
}

/** Whether a section with `values` has a Background, a gradient or a hovered colour on any device. */
export const hasOwnGround = (values: Values): boolean =>
  DEVICES.some(
    (device) =>
      groundAtRest(values, device, undefined, PAGE_GROUND) !== undefined ||
      hoverColourOn(values, device) !== undefined,
  );

/** The Appearance fields an overlay covers. */
const NO_BACKGROUND = {
  lookBackground: undefined,
  lookGradientDirection: undefined,
  lookHoverColor: undefined,
} as const;

/** The ground the overlay of a section with `values` makes over `under`. */
function overlaid(values: Values, under: Ground | "picture"): Ground {
  const { opacity, color } = overlayOf(values);
  if (opacity === "0" && under !== "picture") return under;
  return { on: `${color === "neutral" ? "neutral" : "base-100"}/${opacity}`, behind: under };
}

/**
 * Whether all that's seen of a ground is the page's own surfaces. A see-through one shows what's
 * behind it, so that has to be one too: behind a Reversed section's own, the page isn't, and a
 * picture under an overlay in the page's colour isn't either.
 */
export function isSurface({ on, to = on, behind }: Ground): boolean {
  const colours = [parseColorRef(on), parseColorRef(to)];
  const areSurfaces = colours.every(
    (colour) => colour !== undefined && "role" in colour.base && /^base-\d/.test(colour.base.role),
  );
  if (!areSurfaces) return false;
  if (colours.every((colour) => colour?.opacity === undefined)) return true;
  return typeof behind === "object" && isSurface(behind);
}

/** What {@link textDownTo} reads of the site's components, as data, and of its page. */
type PlaceFacts = Omit<SurfaceFacts, "componentOf"> & {
  readonly componentOf: (type: string) => PlacedKind | undefined;
  /** Whether the first of the nodes is an even section of its page, which the theme may stripe. */
  readonly even?: boolean | undefined;
};

type PlacedKind = NonNullable<ReturnType<SurfaceFacts["componentOf"]>> &
  Drawing & { readonly place?: string | undefined };

/** The text somewhere on a page, what's behind it, and in whose colours: the page's or reversed ones. */
export type TextThere = TextAround & { readonly palette: "colors" | "inverse" };

/**
 * The text in the last of `nodes`, which run from a section down to an element, on `device`
 * (#3026): its colour as it's drawn there, and all that's behind it. The one answer the Edit panel
 * and Site Check measure on.
 *
 * What a site's own component draws itself on isn't known, so its text counts as on what's round it.
 */
export function textDownTo(
  nodes: readonly NodeDoc[],
  facts: PlaceFacts,
  device: Breakpoint = "desktop",
): TextThere {
  let around: TextAround = ON_PAGE;
  let palette: TextThere["palette"] = "colors";
  const [section] = nodes;
  const even = facts.even === true && section !== undefined;
  const striped = even && facts.valuesOf(section).colors !== "inverse";
  for (const [at, node] of nodes.entries()) {
    const component = facts.componentOf(node.type);
    const values = { ...component?.defaults, ...facts.valuesOf(node) };
    const parent = nodes[at - 1];
    const own = ownSurfaceOf(facts, node, parent);
    if (at === 0 || (component?.place === "section" && parent?.type !== FOOTER_COLUMN)) {
      palette = values.colors === "inverse" ? "inverse" : "colors";
      const ground = typeof own === "object" && "ground" in own ? own.ground : undefined;
      const frame = { ground, text: textOf(ground) };
      around = textInSection(component ?? {}, values, frame, device, { even: even && at === 0 });
      continue;
    }
    // Its frame and its Appearance aren't drawn in a Footer column (5.39).
    if (component?.place === "section") continue;
    if (own === "flipped") {
      palette = palette === "inverse" ? "colors" : "inverse";
      around = ON_PAGE;
    } else if (own !== undefined && "ground" in own) {
      const text = textOf(own.ground) ?? "base-content";
      const on: TextOn = { text, on: own.ground, by: "background" };
      around = { ...givenText(on), colour: text === "base-content" ? "page" : "background" };
    }
    around = drawnOn(values, around, device).inside;
    if (typeof own === "object" && "box" in own) around = inBox(around, own.box, striped);
  }
  return { ...around, palette };
}

/** The text's colour the theme pairs with `ground`, where that isn't the page's own. */
function textOf(ground: ColorRole | undefined): ColorRole | undefined {
  const paired = ground === undefined ? undefined : PAIRED[ground];
  return paired === "base-content" ? undefined : paired;
}

/**
 * The text in a box filled with a surface of the page, with `around` it, as `useBox` draws it: the
 * page's, but for a Text colour someone chose, which is for the text in the boxes too.
 */
function inBox(around: TextAround, box: Box, striped: boolean): TextAround {
  const ground: Ground =
    box === "card" ? { on: "base-100", surface: striped ? "stripedCard" : "card" } : { on: box };
  const inside = ({ text }: TextOn): TextOn => ({
    text: around.chosen ? text : "base-content",
    ...ground,
    by: "frame",
  });
  return {
    ...givenText(inside(around.rest), inside(around.hovered)),
    chosen: around.chosen,
  };
}
