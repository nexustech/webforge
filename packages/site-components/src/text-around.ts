import {
  type Breakpoint,
  type ColorRole,
  type Ground,
  isFaint,
  type NodeDoc,
  PARTLY_HOVERED_VARIANTS,
  parseColorRef,
  ROUND_HOVERED_VARIANT,
  sameJson,
  type TextOn,
  textOnName,
  textOnVariable,
} from "@webforge/model";
import {
  backgroundColourOn,
  gradientEndsOn,
  hasHoverColour,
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
   * see-through colour the theme pairs no text with. One for each state, as a hovered Background
   * takes the place of the one at rest.
   */
  readonly under: { readonly rest: string; readonly hovered: string };
  /**
   * Over an overlay with a Text colour chosen: the colour the text has there if not, one the theme's CSS
   * works out included, which what keeps the overlay's still has.
   */
  readonly overlays?: { readonly rest: string; readonly hovered: string } | undefined;
  readonly rest: TextOn;
  /** With the pointer on the item, and so on what's round it too. */
  readonly hovered: TextOn;
  /**
   * While only some of what's round it that has a colour for it is hovered (#3078): the outermost, then
   * the outermost two (`PARTLY_HOVERED_VARIANTS`). None with fewer than two of those round it.
   */
  readonly partly?: readonly Partly[] | undefined;
  /** How many of what's round it have a colour for when they're hovered, on any device; none for 0. */
  readonly hoverable?: number | undefined;
};

/** The text while some of what's round it is hovered, and what it is {@link TextAround.under}. */
type Partly = { readonly on: TextOn; readonly under: string };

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
  under: { rest: rest.text, hovered: hovered.text },
  rest,
  hovered,
});

/** The page's own text, on the page. */
const ON_PAGE = givenText({ text: "base-content", on: "base-100", by: "frame" });
export const PAGE_TEXT: TextsAround = onEveryDevice(ON_PAGE);

/**
 * What's round an element whose text has a colour of its own, a Button's label (#3017): what it's on
 * decides on a Background of its own, though a Text colour chosen round it doesn't reach it. A Hero's
 * buttons over its overlay are in the colour that reads there (#3076).
 */
export const forOwnText = (around: TextsAround): TextsAround =>
  eachDevice((device) => {
    const { chosen, under, overlays = under, rest, hovered, partly } = around[device];
    if (!chosen) return around[device];
    return {
      ...around[device],
      chosen: false,
      rest: { ...rest, text: overlays.rest },
      hovered: { ...hovered, text: overlays.hovered },
      ...(partly && {
        partly: partly.map((each) => ({ ...each, on: { ...each.on, text: each.under } })),
      }),
    };
  });

/**
 * `inside`, what's in something that covers all that's `around` it, such as a card: what's round that
 * still counts as hovered, or not, for what's in it ({@link TextAround.partly}).
 */
export const covering = (
  inside: TextAround,
  { partly, hoverable }: Pick<TextAround, "partly" | "hoverable">,
): TextAround => ({
  ...inside,
  ...(partly && {
    partly: partly.map(() => ({ on: inside.rest, under: inside.under.rest })),
  }),
  ...(hoverable && { hoverable }),
});

/** What's behind a section in the page's own colours: the page. */
const PAGE_GROUND: Ground = { on: "base-100" };

/** What's behind the section with `values`, which its own Background covers with its frame's colour. */
const behindSection = (values: Values): NonNullable<Ground["behind"]> =>
  values.colors === "inverse" ? "otherPalette" : PAGE_GROUND;

/** The ground `colours`, one or a gradient's two, make over `behind`. */
export function groundOf(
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
 * What a colour asks of the text on it: the role the theme pairs with it; the name of the one its
 * CSS works out; `seeThrough`, for a colour with no pair that isn't solid; or `faint`, too
 * see-through to decide.
 */
type Asks = { readonly role: ColorRole } | { readonly name: string } | "seeThrough" | "faint";

/** What `ground`, a solid one, asks of the text on it. */
const nameOr = (ground: Ground): Asks => {
  const name = textOnName(ground);
  return name === undefined ? "seeThrough" : { name };
};

/** What colour ref `ref` asks of the text on it, or `undefined` for no colour. */
function askedBy(ref: string | undefined): Asks | undefined {
  const colour = ref === undefined ? undefined : parseColorRef(ref);
  if (colour === undefined) return undefined;
  if (isFaint(colour)) return "faint";
  const paired =
    "role" in colour.base && colour.shade === undefined ? PAIRED[colour.base.role] : undefined;
  if (paired !== undefined) return { role: paired };
  return colour.opacity === undefined ? nameOr({ on: ref ?? "" }) : "seeThrough";
}

export type Values = Readonly<Record<string, unknown>>;

/** What an item's Background on `device`, or its gradient, drawn over it, asks of its text. */
function askedAtRest(values: Values, device: Breakpoint): Asks | undefined {
  const ends = gradientEndsOn(values, device);
  const colours = ends?.flatMap((end) => parseColorRef(end) ?? []) ?? [];
  // One see-through end shows the Background under it, which then decides as it would alone.
  if (colours.length > 0 && !colours.some(isFaint)) {
    const solid = colours.every(({ opacity }) => opacity === undefined);
    const [on, to] = ends ?? [];
    return solid && on !== undefined && to !== undefined ? nameOr({ on, to }) : "seeThrough";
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
export type Drawn = {
  /**
   * Its text's class at rest, "" for none; with the one it has while what's round it is hovered, where
   * that changes what's seen through its Background (`ROUND_HOVERED_VARIANT`), or some of it is.
   */
  readonly rest: string;
  /** Its text's class when hovered, "" for none. */
  readonly hovered: string;
  /**
   * Whether a Background of its own gives the text a colour the page's isn't, at rest and hovered:
   * the links in it take it too, as Brand can't be read for sure there.
   */
  readonly links: { readonly rest: boolean; readonly hovered: boolean };
  /** The text in it. */
  readonly inside: TextAround;
  /**
   * The text in it while what's round it is hovered and it isn't, which its Background can show
   * through: `inside` has it with the pointer on it.
   */
  readonly beside: TextOn;
  /** The same while only some of it is, in each state of `around`'s. */
  readonly partly: readonly Partly[];
};

/** A colour of text, and which kind it is. */
type Ink = { readonly text: string; readonly colour: TextColour };

/** The text on a ground, which is `ground` as its name has it. */
type Inked = Ink & { readonly ground: Ground };

/** What's behind an item's own Background: the text it has there, and the ground, if known. */
type Backdrop = Ink & { readonly under: string };

/** The text on a colour that asks `asks`, over `behind`, as it is without {@link readable}. */
function inkOf(asks: Asks, { text, colour, under }: Backdrop): Ink {
  const kindOf = (role: string): TextColour => (role === "base-content" ? "page" : "background");
  if (asks === "faint") return { text, colour };
  // It goes back from a Background's: that one is chosen for a colour that's covered.
  if (asks === "seeThrough") {
    return colour === "background"
      ? { text: under, colour: under === "base-content" ? "page" : "set" }
      : { text, colour };
  }
  return "name" in asks
    ? { text: asks.name, colour: "background" }
    : { text: asks.role, colour: kindOf(asks.role) };
}

/**
 * `ink` on `ground` (#3017): where that's see-through and all that's seen of it is known, the name
 * of the colour the theme works out there, which is `ink` wherever that can be read. The page's own
 * text on its own surfaces always can.
 */
function readable(ink: Ink, ground: Ground): Inked {
  const kept = { ...ink, ground };
  const colours = [ground.on, ...(ground.to === undefined ? [] : [ground.to])];
  const solid = colours.every((colour) => parseColorRef(colour)?.opacity === undefined);
  if (solid || (ink.text === "base-content" && isSurface(ground))) return kept;
  return named(ink.text, ground) ?? kept;
}

/** `text` as the colour the theme works out on `ground`; `undefined` where that can't be known. */
function named(text: string, ground: Ground): Inked | undefined {
  // A name is the text of what's behind it, which the theme works out in the same way.
  const over = parseColorRef(text) === undefined ? ground : { ...ground, from: text };
  const name = textOnName(over);
  return name === undefined ? undefined : { text: name, colour: "background", ground: over };
}

/** *Same as theme*, the choice that leaves a colour to the theme, in a colour field that offers it. */
export const THEMES = "theme";

/**
 * Whether an element that is a graphic (an Icon) draws itself in the colour that goes with what it's on
 * (#3009, `useMarkColour`), its own Background included, and not in a colour chosen for it.
 */
export const followsGround = (
  component: { readonly graphic?: boolean | undefined },
  values: Readonly<Record<string, unknown>>,
): boolean => component.graphic === true && values.color === THEMES;

/**
 * Whether a mark with `values` on `device`, with `around` it, is in the theme's main colour, at rest and
 * with the pointer on it: on the page's surfaces alone, whatever Text colour was chosen round it.
 * Elsewhere it's in the text's (#2979). What draws one (`useMarkColour`) and what measures one
 * (`textsByColour`) both ask this. What's round it may be hovered where the mark isn't, which can
 * show another colour through its Background: the main colour has to do for both.
 */
export function isMainMark(values: Values, around: TextAround, device: Breakpoint) {
  const { inside, beside, partly } = drawnOn(values, around, device);
  const rest = [inside.rest, beside, ...partly.map(({ on }) => on)].every(isSurface);
  const changes = hoverColourOn(values, device) !== undefined;
  return { rest, hovered: changes ? isSurface(inside.hovered) : rest };
}

/**
 * Whether an item with a `tint` of its own (`OwnSurface`) draws it with `around` it: on the page's
 * surfaces alone. What draws one and what measures one
 * both ask this.
 */
export const takesTint = ({
  rest,
  hovered,
  partly = [],
}: Pick<TextAround, "rest" | "hovered" | "partly">): boolean =>
  [rest, hovered, ...partly.map(({ on }) => on)].every(isSurface);

/** Whether it does with `values` of its own: a Background chosen for it takes the tint's place. */
export const drawsTint = (values: Values, around: TextAround, device: Breakpoint): boolean =>
  backgroundColourOn(values, device) === undefined && takesTint(around);

/** Whether `asks` is a role: the text's colour is the theme's, or the page's again inside it. */
const isPaired = (asks: Asks | undefined) => typeof asks === "object" && "role" in asks;

/** The class for `text`, a role or a {@link textOnName}, without its mark. */
export const textClass = (text: string) =>
  text.startsWith("on-") ? `text-(${textOnVariable(text)})` : `text-${text}`;

/**
 * The {@link textOnName} in `className`, a class the app draws a text's colour with, and what's before
 * it there (`hover:`, `md:`); `undefined` for any other class.
 */
export function textNameIn(className: string) {
  const [, before = "", name] = /^(.*)text-\(--wf-(on-[\w-]+)\)!$/.exec(className) ?? [];
  return name === undefined ? undefined : { before, name };
}

/** The one of two colours that is further from the page's: a box in it has to allow for either. */
const further = (one: TextColour, other: TextColour): TextColour =>
  one === "background" || other === "background"
    ? "background"
    : one === "set" || other === "set"
      ? "set"
      : "page";

const NO_LINKS = { rest: false, hovered: false } as const;

/** Whether two grounds are the same, to the last colour that shows through. */
const isSame = (one: Ground, other: Ground) => sameJson(one, other);

/**
 * What an item with `values` draws its text in on `device`, with `around` it. `behind` is what a
 * section's own Background shows where it's see-through: that covers its frame's colour, so the text
 * on it starts from the page's, not from the one the frame gives.
 */
export function drawnOn(
  values: Values,
  around: TextAround,
  device: Breakpoint,
  behind?: Ground["behind"],
): Drawn {
  const own = textColourOn(values, device);
  const hoverOn = hoverColourOn(values, device);
  const covers = backgroundColourOn(values, device) !== undefined;
  // Most items have no colour of their own here. One hovered on another device still counts, as the
  // site's stylesheet counts it on every device (#3078).
  if (
    own === undefined &&
    hoverOn === undefined &&
    !covers &&
    gradientEndsOn(values, device) === undefined
  ) {
    return {
      rest: "",
      hovered: "",
      links: NO_LINKS,
      inside: hasHoverColour(values)
        ? {
            ...around,
            ...insideOne(values, around, around.partly ?? [], {
              on: around.hovered,
              under: around.under.hovered,
            }),
          }
        : around,
      beside: around.hovered,
      partly: around.partly ?? [],
    };
  }
  const section = behind !== undefined;
  const [restRound, hoveredRound] = [groundUnder(around.rest), groundUnder(around.hovered)];
  const backdrop = (covered: boolean, text: string, under: string): Backdrop =>
    covered
      ? { text: "base-content", colour: "page", under: "base-content" }
      : { text, colour: around.colour, under };
  const atRestOver = (round: Ground) => groundAtRest(values, device, behind ?? round, round);

  const asked = askedAtRest(values, device);
  // A gradient alone is over the frame's colour, whose text it keeps.
  const restOver = backdrop(section && covers, around.rest.text, around.under.rest);
  const rest = inked(asked, atRestOver(restRound), restOver);
  // What's round it may be hovered where the item isn't, which changes what shows through it.
  const steady = section || isSame(restRound, hoveredRound);
  const roundHovered = steady
    ? rest
    : inked(
        asked,
        atRestOver(hoveredRound),
        backdrop(false, around.hovered.text, around.under.hovered),
      );

  // And only some of it may be, as when the pointer is on the section and beside a box in it (#3078).
  const roundPartly = (around.partly ?? []).map(({ on, under }) => ({
    on,
    under,
    ink: inked(asked, atRestOver(groundUnder(on)), backdrop(false, on.text, under)),
  }));

  const hoverAsks = askedBy(hoverOn);
  // Hovered, its colour takes the place of the Background and the gradient.
  const hoverGround =
    hoverOn === undefined ? undefined : groundOf([hoverOn], behind ?? hoveredRound);
  const hovered = inked(
    hoverAsks,
    hoverGround,
    backdrop(section, around.hovered.text, around.under.hovered),
  );

  const chosen = around.chosen || own !== undefined;
  // It has the text around it anyway, where that's the one for it in both states.
  const isAround =
    !isGiven(asked) &&
    rest?.text === around.rest.text &&
    roundHovered?.text === (steady ? around.rest : around.hovered).text &&
    roundPartly.every(({ on, ink }) => ink?.text === on.text);
  const restClass = rest === undefined || isAround ? "" : `${textClass(rest.text)}!`;
  /** The class of each state with only some of what's round it hovered, where that changes it. */
  const partlyClasses = roundPartly.map(({ ink }, at) => {
    const before = at === 0 ? rest : roundPartly[at - 1]?.ink;
    return restClass === "" || ink === undefined || ink.text === before?.text
      ? ""
      : ` ${PARTLY_HOVERED_VARIANTS[at]}:${textClass(ink.text)}!`;
  });
  const roundClass =
    restClass === "" || roundHovered === undefined || roundHovered.text === rest?.text
      ? ""
      : ` ${ROUND_HOVERED_VARIANT}:${textClass(roundHovered.text)}!`;
  /** The text's class when hovered; with none of its own it goes back to the one around it. */
  const hoverClass = () => {
    if (hovered === undefined) return "";
    if (isGiven(hoverAsks)) return `hover:${textClass(hovered.text)}!`;
    const has = restClass === "" ? around.hovered.text : roundHovered?.text;
    if (hovered.text === has) return "";
    return !section && hovered.text === around.hovered.text
      ? "hover:text-inherit!"
      : `hover:${textClass(hovered.text)}!`;
  };
  const atRest = rest?.colour ?? around.colour;
  /** Its text with the pointer on it, and so on what's round it. */
  const pointedAt = hovered ?? roundHovered;
  const whenHovered = pointedAt?.colour ?? atRest;
  /** What's in it finds: its own colours, else what's round it in the same state. */
  const told = (round: TextOn, ink: Inked | undefined): TextOn => {
    const text = own ?? (around.chosen ? round.text : (ink?.text ?? round.text));
    return ink === undefined ? { ...round, text } : { text, ...ink.ground, by: "background" };
  };
  const beside = told(around.hovered, roundHovered);
  const partly = roundPartly.map(({ on, under, ink }) => ({
    on: told(on, ink),
    under: isPaired(asked) ? "base-content" : under,
  }));
  return {
    rest: chosen ? "" : `${restClass}${partlyClasses.join("")}${roundClass}`,
    hovered: chosen ? "" : hoverClass(),
    links: {
      rest: isBand(asked, rest),
      hovered: isBand(hoverAsks, hovered),
    },
    inside: {
      colour: further(atRest, whenHovered),
      chosen,
      under: {
        rest: isPaired(asked) ? "base-content" : around.under.rest,
        hovered: isPaired(hoverAsks ?? asked) ? "base-content" : around.under.hovered,
      },
      rest: told(around.rest, rest),
      hovered: told(around.hovered, pointedAt),
      ...insideOne(values, around, partly, {
        on: beside,
        under: isPaired(asked) ? "base-content" : around.under.hovered,
      }),
    },
    beside,
    partly,
  };
}

/**
 * What's {@link TextAround.partly} hovered in an item with `values`: `partly`, the item's own, and, where
 * it has a colour for when it's hovered and something round it has too, `beside` it with it not hovered.
 */
function insideOne(
  values: Values,
  { hoverable = 0 }: TextAround,
  partly: readonly Partly[],
  beside: Partly,
): Pick<TextAround, "partly" | "hoverable"> {
  const isOne = hasHoverColour(values);
  const now = isOne && hoverable > 0 ? [...partly, beside] : partly;
  const count = hoverable + (isOne ? 1 : 0);
  return {
    ...(now.length === 0 ? {} : { partly: now.slice(0, PARTLY_HOVERED_VARIANTS.length) }),
    ...(count === 0 ? {} : { hoverable: count }),
  };
}

/** Whether what a colour asks for is a text of its own, and not the one it has already. */
const isGiven = (asks: Asks | undefined) => typeof asks === "object";

/**
 * Whether `ink`, on a colour that asks `asks`, goes with that colour and isn't the page's text: not on
 * a page surface, nor on one too faint to decide.
 */
const isBand = (asks: Asks | undefined, ink: Ink | undefined) =>
  asks === "seeThrough"
    ? ink?.colour === "background"
    : typeof asks === "object" && !("role" in asks && asks.role === "base-content");

/** The text on `ground`, which asks `asks`, over `backdrop`; `undefined` for no Background. */
function inked(
  asks: Asks | undefined,
  ground: Ground | undefined,
  backdrop: Backdrop,
): Inked | undefined {
  if (ground === undefined) return undefined;
  // A faint gradient alone asks for nothing, as a faint Background does.
  return readable(inkOf(asks ?? "faint", backdrop), ground);
}

/**
 * The text around what an element with `values` holds, from what's `around` the element: its own
 * Text colour and Background taken in.
 */
export function textInside(values: Values, around: TextsAround): TextsAround {
  return eachDevice((device) => drawnOn(values, around[device], device).inside);
}

/**
 * Whether an item with `values` leaves its text to what's round it at rest: with no Background, or one
 * too faint to decide. A faint gradient over a stronger Background doesn't.
 */
export const takesTextAround = (values: Values): boolean =>
  DEVICES.every((device) => {
    const asked = askedAtRest(values, device);
    return asked === undefined || asked === "faint";
  });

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
export const textInSection = (...section: Parameters<typeof drawnInSection>): TextAround =>
  drawnInSection(...section).inside;

/** {@link textInSection}, with the classes that draw it: "" for a text its frame gives it. */
export function drawnInSection(
  component: Drawing,
  values: Values,
  frame: SectionFrame,
  device: Breakpoint,
  { atEdge = false, even = false }: SectionPlace = {},
): Drawn {
  const picture = drawsPictureBehind(component, values);
  const inset = picture && !picturePastEdges(component, values);
  const covered = coversBackground(component, values) && !(atEdge && inset);
  const neutral = overlayOf(values).color === "neutral";
  const text = frame.text ?? (covered && picture && neutral ? "neutral-content" : "base-content");
  const behind = behindSection(values);
  const own = frame.ground ?? "base-100";
  const maybeStriped = own === "base-100" && values.colors !== "inverse";
  const framed: Ground = {
    on: own,
    ...(maybeStriped ? { surface: even ? "stripe" : "section" } : {}),
  };
  if (!covered) {
    return drawnOn(values, givenText({ text, ...framed, by: "frame" }), device, behind);
  }
  const under = picture ? "picture" : (groundAtRest(values, device, behind, framed) ?? framed);
  const hover = picture ? undefined : hoverColourOn(values, device);
  // With no picture, all that's under the overlay is known, so the theme can see to the text (#3017).
  const over = (ground: Ground | "picture"): TextOn => {
    const seen = overlaid(values, ground);
    // The page's text on its own surfaces, or the overlay's on its own colour, can be read.
    const isOwn = text === "base-content" ? isSurface(seen) : seen.on === "neutral" && !seen.to;
    const read = isOwn ? undefined : named(text, seen);
    return { ...(read?.ground ?? seen), text: read?.text ?? text, by: "picture" };
  };
  const [rest, hovered] = [
    over(under),
    over(hover === undefined ? under : groundOf([hover], behind)),
  ];
  const given: TextAround = {
    ...givenText(rest, hovered),
    under: { rest: text, hovered: text },
    // It has its class for it all the same, though the overlay covers the colour.
    ...(hasHoverColour(values) && { hoverable: 1 }),
  };
  // Its Background is under the overlay, so only a Text colour is left to take in.
  const drawn = drawnOn({ ...values, ...NO_BACKGROUND }, given, device);
  if (rest.text === text && hovered.text === text) return drawn;
  if (drawn.inside.chosen) {
    const overlays = { rest: rest.text, hovered: hovered.text };
    return { ...drawn, inside: { ...drawn.inside, overlays } };
  }
  return {
    ...drawn,
    rest: `${textClass(rest.text)}!`,
    hovered: hovered.text === rest.text ? "" : `hover:${textClass(hovered.text)}!`,
  };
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
  const own = color === "neutral" ? "neutral" : "base-100";
  if (under !== "picture") {
    // On its own colour, such as a Hero's frame has in this layout, it can't be told from it.
    const isOwn = under.on === own && under.to === undefined && !under.surface;
    if (opacity === "0" || isOwn) return under;
  }
  return { on: `${own}/${opacity}`, behind: under };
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
export type PlaceFacts = Omit<SurfaceFacts, "componentOf"> & {
  readonly componentOf: (type: string) => PlacedKind | undefined;
  /** Whether the first of the nodes is an even section of its page, which the theme may stripe. */
  readonly even?: boolean | undefined;
  /**
   * Where to keep what's in each node that holds others, for one check of a site: it's asked again for
   * each text in it. By `even` too, as a shared section can be in more than one place, and by device.
   */
  readonly known?:
    | Readonly<Record<"even" | "odd", Readonly<Record<Breakpoint, WeakMap<NodeDoc, Known>>>>>
    | undefined;
};

/** What {@link drawnDownTo} has come to at a node. */
type Known = Pick<TextThere, "palette"> & {
  readonly drawn: Drawn;
  readonly around: TextAround;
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
  const { inside, palette } = drawnDownTo(nodes, facts, device);
  return { ...inside, palette };
}

/** {@link textDownTo}, with what the last of `nodes` draws its text with (`itemClassGroups`). */
export function drawnDownTo(
  nodes: readonly NodeDoc[],
  facts: PlaceFacts,
  device: Breakpoint,
): Drawn & Pick<TextThere, "palette"> {
  const known = facts.known?.[facts.even === true ? "even" : "odd"][device];
  const from =
    known === undefined
      ? -1
      : nodes.findLastIndex((node, at) => at < nodes.length - 1 && known.has(node));
  const start = nodes[from] && known?.get(nodes[from]);
  let drawn = start?.drawn ?? drawnOn({}, ON_PAGE, device);
  let around: TextAround = start?.around ?? ON_PAGE;
  let palette: TextThere["palette"] = start?.palette ?? "colors";
  const [section] = nodes;
  const even = facts.even === true && section !== undefined;
  const striped = even && facts.valuesOf(section).colors !== "inverse";
  for (const [at, node] of nodes.entries()) {
    if (at <= from) continue;
    // What the one before it, which holds it, has come to.
    const holder = nodes[at - 1];
    if (holder !== undefined && at - 1 > from) known?.set(holder, { drawn, around, palette });
    const component = facts.componentOf(node.type);
    const values = { ...component?.defaults, ...facts.valuesOf(node) };
    const parent = nodes[at - 1];
    const own = ownSurfaceOf(facts, node, parent);
    if (at === 0 || (component?.place === "section" && parent?.type !== FOOTER_COLUMN)) {
      palette = values.colors === "inverse" ? "inverse" : "colors";
      const ground = typeof own === "object" && "ground" in own ? own.ground : undefined;
      const frame = { ground, text: textOf(ground) };
      drawn = drawnInSection(component ?? {}, values, frame, device, { even: even && at === 0 });
      around = drawn.inside;
      continue;
    }
    // Its frame and its Appearance aren't drawn in a Footer column (5.39).
    if (component?.place === "section") continue;
    if (own === "flipped") {
      palette = palette === "inverse" ? "colors" : "inverse";
      around = covering(ON_PAGE, around);
    } else if (own !== undefined && "ground" in own) {
      const text = textOf(own.ground) ?? "base-content";
      const on: TextOn = { text, on: own.ground, by: "background" };
      const inside: TextAround = {
        ...givenText(on),
        colour: text === "base-content" ? "page" : "background",
      };
      around = covering(inside, around);
    }
    // A tint is drawn as a Background is.
    const tinted = typeof own === "object" && "tint" in own && drawsTint(values, around, device);
    drawn = drawnOn(tinted ? { ...values, lookBackground: own.tint } : values, around, device);
    around = drawn.inside;
    if (typeof own === "object" && "box" in own) around = inBox(around, own.box, striped);
  }
  return { ...drawn, inside: around, palette };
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
  const given = givenText(inside(around.rest), inside(around.hovered));
  return covering({ ...given, chosen: around.chosen }, around);
}
