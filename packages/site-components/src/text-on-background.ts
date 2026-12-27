import {
  type Breakpoint,
  type ColorRole,
  LINKS_AS_TEXT_CLASS,
  parseColorRef,
} from "@webforge/model";
import {
  appearanceClassGroups,
  backgroundColourOn,
  byDevices,
  type ClassGroup,
  gradientEndsOn,
  hoverColourOn,
  setsTextColour,
} from "./appearance.js";

// The text's colour on a Background someone chose (#2974): the one the theme pairs with it, unless a
// Text colour was chosen too. A shade, a colour of the person's own and a gradient have no pair:
// their text keeps the colour it has, for now (#2974's second part).

/**
 * The colour of the text somewhere on a page, on one device:
 * - `page`: the page's own (`base-content`);
 * - `set`: another, which a section's frame or its picture's overlay gives it;
 * - `background`: another, which goes with a Background someone chose.
 */
export type TextColour = "page" | "set" | "background";

/** What the text around an item is on one device: its colour, and whether someone chose it. */
export type TextAround = {
  readonly colour: TextColour;
  /** A Text colour was chosen there, which outranks {@link colour}: what's beneath it, if not. */
  readonly chosen: boolean;
};

/** {@link TextAround} on each device. */
export type TextsAround = Readonly<Record<Breakpoint, TextAround>>;

/** The same on every device. */
export const onEveryDevice = (around: TextAround): TextsAround => ({
  mobile: around,
  tablet: around,
  desktop: around,
});

/** The page's own text. */
export const PAGE_TEXT: TextsAround = onEveryDevice({ colour: "page", chosen: false });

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
 * What a colour asks of the text on it: the role to draw it in; `unpaired`, a colour with none; or
 * `faint`, too see-through to decide.
 */
type Asks = { readonly role: ColorRole } | "unpaired" | "faint";

/** What colour ref `ref` asks of the text on it, or `undefined` for no colour. */
function askedBy(ref: string | undefined): Asks | undefined {
  const colour = ref === undefined ? undefined : parseColorRef(ref);
  if (colour === undefined) return undefined;
  if ((colour.opacity ?? 100) < FOLLOWED_FROM) return "faint";
  const role =
    "role" in colour.base && colour.shade === undefined ? PAIRED[colour.base.role] : undefined;
  return role === undefined ? "unpaired" : { role };
}

type Values = Readonly<Record<string, unknown>>;

/** What an item's Background asks on `device`, or its gradient's, drawn over it. */
function askedAtRest(values: Values, device: Breakpoint): Asks | undefined {
  const ends = gradientEndsOn(values, device);
  // One see-through end shows the Background under it, which then decides as it would alone.
  if (ends?.every((end) => askedBy(end) !== "faint") === true) return "unpaired";
  return askedBy(backgroundColourOn(values, device));
}

/** What an item draws its text in on one device, and what's in it finds around it. */
type Drawn = {
  /** Its text's class at rest, "" for none. */
  readonly rest: string;
  /** Its text's class when hovered, "" for none. */
  readonly hovered: string;
  /** The text in it. */
  readonly inside: TextAround;
};

/** The colour of text a class of {@link Drawn} gives. */
const colourOf = (role: ColorRole): TextColour => (role === "base-content" ? "page" : "background");

/** The one of two colours that is further from the page's: a box in it has to allow for either. */
const further = (one: TextColour, other: TextColour): TextColour =>
  one === "background" || other === "background"
    ? "background"
    : one === "set" || other === "set"
      ? "set"
      : "page";

function drawnOn(values: Values, around: TextAround, device: Breakpoint): Drawn {
  // Where the text around it follows a Background, text on a colour with no pair keeps the page's
  // colour, as before that Background was followed: a pale shade in a Brand section.
  const roleFor = (asks: Asks | undefined, text: TextColour): ColorRole | undefined => {
    if (asks === undefined || asks === "faint") return undefined;
    if (asks === "unpaired") return text === "background" ? "base-content" : undefined;
    return asks.role;
  };
  const rest = roleFor(askedAtRest(values, device), around.colour);
  const atRest = rest === undefined ? around.colour : colourOf(rest);
  const hoverAsks = askedBy(hoverColourOn(values, device));
  const hovered = roleFor(hoverAsks, atRest);
  // Hovered, a faint colour shows what's behind the item, not its own Background: the text goes
  // back to the colour around it.
  const back = hoverAsks === "faint" && rest !== undefined;
  const whenHovered = hovered === undefined ? (back ? around.colour : atRest) : colourOf(hovered);
  const chosen = around.chosen || setsTextColour(values, device);
  return {
    rest: chosen || rest === undefined ? "" : `text-${rest}!`,
    hovered: chosen
      ? ""
      : hovered !== undefined
        ? `hover:text-${hovered}!`
        : back
          ? "hover:text-inherit!"
          : "",
    inside: { colour: further(atRest, whenHovered), chosen },
  };
}

/**
 * The text around what an item with `values` holds, from what's `around` the item: its own Text
 * colour and Background taken in.
 */
export function textInside(values: Values, around: TextsAround): TextsAround {
  return {
    mobile: drawnOn(values, around.mobile, "mobile").inside,
    tablet: drawnOn(values, around.tablet, "tablet").inside,
    desktop: drawnOn(values, around.desktop, "desktop").inside,
  };
}

/** Whether text on a colour that asks `asks` is another than the page's: it's no page surface. */
const isBand = (asks: Asks | undefined) =>
  typeof asks === "object" && colourOf(asks.role) === "background";

/**
 * The classes that make an item's text, and the links in it, readable on its own Background, by the
 * field that asks for them; none without a Background or a colour when hovered. They're marked to
 * win, as a Text colour is, over the colour its section's frame gives it. Links take the text's
 * colour whoever chose it, as Brand can't be read for sure on Brand or beside it.
 */
export function textOnBackgroundGroups(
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

/**
 * Each class an item's Appearance gives it, by the control that set it, for the CSS tab (3.14) and
 * *Move this look to CSS* (CT-8): {@link appearanceClassGroups}, then the text's on its Background,
 * a group of its own under the same field. From the item's values alone, so one it doesn't draw
 * where it is (over a picture, under a chosen Text colour) is here too: both leave those out.
 */
export const itemClassGroups = (values: Values): readonly ClassGroup[] => [
  ...appearanceClassGroups(values),
  ...textOnBackgroundGroups(values),
];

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
