import {
  type Breakpoint,
  GRADIENT_END_DEFAULTS,
  isResponsiveValue,
  type Responsive,
  resolveResponsive,
} from "@webforge/model";
import { colorClass } from "./color-class.js";
import { onAnyDevice } from "./hidden-fields.js";
import { DEVICES } from "./responsive-classes.js";
import { COLOUR_FIELDS } from "./text-colour-fields.js";

// What an item's Appearance values say of its colours: its text's, its Background's, its gradient's
// and the one it has when hovered. Apart from `appearance.ts`, whose fields and their labels Site
// Check, in main, has no use for.

/** The Appearance values among a component's, as its render or the document has them. */
type AppearanceValues = { readonly [field: string]: unknown };

/** A gradient's directions (CT-4): down, across, and the two diagonals. */
export const GRADIENT_DIRECTIONS = [
  "default",
  "toBottom",
  "toRight",
  "toBottomRight",
  "toTopRight",
] as const;

/** Whether `direction` draws a gradient. */
const isDirection = (direction: unknown): boolean =>
  direction !== "default" && (GRADIENT_DIRECTIONS as readonly unknown[]).includes(direction);

/**
 * A gradient draws with its direction (CT-4), each end without a colour of its own with its default
 * (CT-10): an older site, a pasted look or an AI app's edit may set a direction alone.
 */
export const hasGradient = (values: AppearanceValues): boolean =>
  onAnyDevice(values.lookGradientDirection, isDirection);

/** A colour of the group's own: a theme colour, not *Theme's*. */
export const ownColour = (value: unknown): boolean => colorClass("text", value) !== "";

/** `value`, set once or per device, as `device` has it. */
export const valueOn = (value: unknown, device: Breakpoint): unknown =>
  isResponsiveValue(value as Responsive<unknown>)
    ? resolveResponsive(value as Responsive<unknown>, device)
    : value;

/** The colour ref `value` gives on `device`, or `undefined` where it leaves the item's own. */
function refOn(value: unknown, device: Breakpoint): string | undefined {
  const ref = valueOn(value, device);
  return typeof ref === "string" && ownColour(ref) ? ref : undefined;
}

/** The fields that give an item's own text a colour: the group's Colour, a Heading's own. */
const TEXT_COLOUR_FIELDS = Object.entries(COLOUR_FIELDS)
  .filter(([, use]) => use === "own")
  .map(([field]) => field);

/**
 * The colour chosen for an item's own text on `device`, as a colour ref, if one was: the group's
 * over a Heading's own, as its class wins.
 */
export const textColourOn = (values: AppearanceValues, device: Breakpoint): string | undefined =>
  TEXT_COLOUR_FIELDS.flatMap((field) => refOn(values[field], device) ?? []).at(-1);

/** Whether the Appearance group's Text colour gives an item one of its own on any device. */
export const hasOwnTextColour = (values: AppearanceValues): boolean =>
  DEVICES.some((device) => textColourOn(values, device) !== undefined);

/**
 * Whether the Appearance group gives an item a background of its own on any device: a colour, or a
 * gradient (CT-4). A Header joined to a section with one sits on it (HH-1).
 */
export const hasOwnBackground = (values: AppearanceValues): boolean =>
  onAnyDevice(values.lookBackground, ownColour) || hasGradient(values);

/** Whether the Appearance group gives an item a background of its own when hovered. */
export const hasHoverColour = (values: AppearanceValues): boolean =>
  onAnyDevice(values.lookHoverColor, ownColour);

/** An item's Background on `device`, as a colour ref; none where it leaves the item's own. */
export const backgroundColourOn = (values: AppearanceValues, device: Breakpoint) =>
  refOn(values.lookBackground, device);

/** An item's Background when hovered on `device`, as a colour ref, if it has one. */
export const hoverColourOn = (values: AppearanceValues, device: Breakpoint) =>
  refOn(values.lookHoverColor, device);

/**
 * The two ends of the gradient an item draws on `device`, as colour refs, each its default without
 * a colour of its own (CT-10); `undefined` where it draws none.
 */
export function gradientEndsOn(
  values: AppearanceValues,
  device: Breakpoint,
): readonly string[] | undefined {
  if (!isDirection(valueOn(values.lookGradientDirection, device))) return undefined;
  return (Object.keys(GRADIENT_END_DEFAULTS) as (keyof typeof GRADIENT_END_DEFAULTS)[]).map(
    (name) => refOn(values[name], device) ?? GRADIENT_END_DEFAULTS[name],
  );
}

/**
 * The colours the Appearance group fills an item with on each device, smallest first, as colour
 * refs (HH-2): a gradient's two ends where it draws one (each its default without its own), else
 * its Background; none on a device where it leaves the item's own. A Header joined to a section
 * sits on them.
 */
export function backgroundColoursOf(values: AppearanceValues): readonly (readonly string[])[] {
  return DEVICES.map((device) => {
    const background = backgroundColourOn(values, device);
    return gradientEndsOn(values, device) ?? (background === undefined ? [] : [background]);
  });
}
