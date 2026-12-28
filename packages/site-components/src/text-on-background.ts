import {
  type Breakpoint,
  type ColorRef,
  type ColorRole,
  LINKS_AS_TEXT_CLASS,
  parseColorRef,
  textOnName,
  textOnVariable,
} from "@webforge/model";
import { appearanceClassGroups, byDevices, type ClassGroup } from "./appearance.js";
import {
  backgroundColourOn,
  gradientEndsOn,
  hoverColourOn,
  textColourOn,
} from "./background-values.js";

// The text's colour on a Background someone chose (#2974): the one the theme pairs with it, unless a
// Text colour was chosen too. A shade, a colour of the person's own and a gradient have no pair: the
// theme's CSS works theirs out (`textOnGround` in `@webforge/themes`), and it's named here. Only on
// a solid one: what shows through a see-through one can be anything (a picture, the page behind a
// Reversed section, another Background), so its text is as it would be without that working out.

/**
 * The colour of the text somewhere on a page, on one device:
 * - `page`: the page's own (`base-content`);
 * - `set`: another, which a section's frame or its picture's overlay gives it;
 * - `background`: another, which goes with a Background someone chose.
 */
type TextColour = "page" | "set" | "background";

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
   * What shows through it, where it isn't solid: another ground, or `otherPalette`, the page in its
   * own colours, behind a section in the other ones.
   */
  readonly behind?: Ground | "otherPalette";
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

/** The text a section's frame, or its picture's overlay, gives what's in it, on every device. */
export const givenText = (ground: TextOn): TextsAround =>
  onEveryDevice({
    colour: ground.text === "base-content" ? "page" : "set",
    chosen: false,
    under: ground.text,
    rest: ground,
    hovered: ground,
  });

/** The page's own text. */
export const PAGE_TEXT: TextsAround = givenText({
  text: "base-content",
  on: "base-100",
  by: "frame",
});

/** What's behind a section in the page's own colours: the page. */
const PAGE_GROUND: Ground = { on: "base-100" };

/** What's behind the section with `values`, which its own Background covers with its frame's colour. */
export const behindSection = (values: Values): NonNullable<Ground["behind"]> =>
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
type Asks = { readonly role: ColorRole } | { readonly name: string } | "seeThrough" | "faint";

/** Whether `colour` is too see-through to decide its text's colour. */
export const isFaint = (colour: ColorRef) => (colour.opacity ?? 100) < FOLLOWED_FROM;

/** What colour ref `ref` asks of the text on it, or `undefined` for no colour. */
function askedBy(ref: string | undefined): Asks | undefined {
  const colour = ref === undefined ? undefined : parseColorRef(ref);
  if (colour === undefined) return undefined;
  if (isFaint(colour)) return "faint";
  const paired =
    "role" in colour.base && colour.shade === undefined ? PAIRED[colour.base.role] : undefined;
  if (paired !== undefined) return { role: paired };
  return colour.opacity === undefined ? { name: textOnName([colour]) } : "seeThrough";
}

type Values = Readonly<Record<string, unknown>>;

/** What an item's Background on `device`, or its gradient, drawn over it, asks of its text. */
function askedAtRest(values: Values, device: Breakpoint): Asks | undefined {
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
const groundUnder = ({ on, to, behind }: TextOn): Ground => ({
  on,
  ...(to === undefined ? {} : { to }),
  ...(behind === undefined ? {} : { behind }),
});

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
function inkOf(asks: Asks | undefined, colour: TextColour, under: string): Ink | undefined {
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

function drawnOn(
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
 * The text around what an item with `values` holds, from what's `around` the item: its own Text
 * colour and Background taken in. `behind` is what's behind that Background, where it isn't what's
 * around the item: a section's ({@link behindSection}).
 */
export function textInside(
  values: Values,
  around: TextsAround,
  behind?: Ground["behind"],
): TextsAround {
  return {
    mobile: drawnOn(values, around.mobile, "mobile", behind).inside,
    tablet: drawnOn(values, around.tablet, "tablet", behind).inside,
    desktop: drawnOn(values, around.desktop, "desktop", behind).inside,
  };
}

/**
 * The colour, as {@link TextOn} has it, of an element's text that has none of its own, on a
 * computer: what the colour field measures for a Heading's *Text* (#2974). `chain` is the values
 * from its section's down to its own, each with its kind's look. What a section's frame gives its text isn't known
 * here, so it counts as the page's. Its own Text colour isn't counted, being another field's.
 */
export function inheritedTextColour(chain: readonly Values[]): string {
  let around = PAGE_TEXT;
  for (const [at, values] of chain.entries()) {
    // A Reversed section starts again from its own page colour.
    if (values.colors === "inverse") around = PAGE_TEXT;
    const own =
      at === chain.length - 1 ? { ...values, lookColor: undefined, color: undefined } : values;
    around = textInside(own, around);
  }
  return around.desktop.rest.text;
}

/** Whether text on a colour that asks `asks` is another than the page's: it's no page surface. */
const isBand = (asks: Asks | undefined) =>
  inkOf(asks, "page", "base-content")?.colour === "background";

/**
 * The classes that make an item's text, and the links in it, readable on its own Background, by the
 * field that asks for them; none without a Background or a colour when hovered. They're marked to
 * win, as a Text colour is, over the colour its section's frame gives it. Links take the text's
 * colour whoever chose it, as Brand can't be read for sure on Brand or beside it.
 */
function textOnBackgroundGroups(
  values: Values,
  around: TextsAround = PAGE_TEXT,
): readonly ClassGroup[] {
  const on = (device: Breakpoint) => drawnOn(values, around[device], device);
  const links = (asks: (device: Breakpoint) => Asks | undefined, name: string) =>
    byDevices((device) => (isBand(asks(device)) ? name : ""));
  return [
    { field: "lookBackground", classes: byDevices((device) => on(device).rest) },
    {
      field: "lookBackground",
      classes: links((device) => askedAtRest(values, device), LINKS_AS_TEXT_CLASS),
    },
    { field: "lookHoverColor", classes: byDevices((device) => on(device).hovered) },
    {
      field: "lookHoverColor",
      classes: links(
        (device) => askedBy(hoverColourOn(values, device)),
        `hover:${LINKS_AS_TEXT_CLASS}`,
      ),
    },
  ]
    .filter(({ classes }) => classes !== "")
    .map((group) => ({ ...group, byPlace: true }));
}

/** Text round an item on a Background it follows, which one on a see-through colour goes back from. */
const ON_BACKGROUND = onEveryDevice({ ...PAGE_TEXT.desktop, colour: "background" });

/**
 * Each class an item's Appearance gives it, by the control that set it, for the CSS tab (3.14) and
 * *Move this look to CSS* (CT-8): {@link appearanceClassGroups}, then the text's on its Background,
 * a group of its own under the same field. From the item's values alone, so one it doesn't draw
 * where it is (over a picture, under a chosen Text colour, or for a see-through Background only on
 * another one) is here too: both leave those out.
 */
export function itemClassGroups(values: Values): readonly ClassGroup[] {
  const onPage = textOnBackgroundGroups(values);
  const onAnother = textOnBackgroundGroups(values, ON_BACKGROUND).filter(
    ({ classes }) => !onPage.some((group) => group.classes === classes),
  );
  return [...appearanceClassGroups(values), ...onPage, ...onAnother];
}

/**
 * {@link textOnBackgroundGroups}' classes, joined: "" for none. Without the `links`' for an item
 * that holds no running text (a Button, an Icon).
 */
export const textOnBackgroundClasses = (
  values: Values,
  around?: TextsAround,
  links = true,
): string =>
  textOnBackgroundGroups(values, around)
    .filter(({ classes }) => links || !classes.includes(LINKS_AS_TEXT_CLASS))
    .map(({ classes }) => classes)
    .join(" ");

/**
 * The text's class alone, at rest: what a Header joined to a section takes of it (HH-1). It has no
 * links in running text, and isn't hovered with the section.
 */
export const textOnBackgroundAtRest = (values: Values): string =>
  byDevices((device) => drawnOn(values, PAGE_TEXT[device], device).rest);
