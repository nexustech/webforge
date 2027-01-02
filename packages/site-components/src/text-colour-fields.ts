import {
  type Breakpoint,
  type Responsive,
  resolveResponsive,
  TEXT_STYLES,
  type TextStyle,
} from "@webforge/model";
import { type Hiding, hiddenFieldsOf, onEachDevice } from "./hidden-fields.js";

/**
 * Every colour field a component of Webforge's has, by name, and what it colours (#2945): the
 * element's own text, or its drawing on a graphic component (an Icon, Social links); a section's
 * title; its subtitle; the ground under it, for a background (`lookHoverColor` is one too) or a
 * gradient's ends; or its border. A test walks the library and fails on a colour field missing
 * here, so a new one has to choose. A site's own components can't have a colour field.
 * Text on a ground is measured by `textsByColour`, at rest and hovered (#2980).
 */
export const COLOUR_FIELDS = {
  color: "own",
  lookColor: "own",
  lookTitleColor: "title",
  lookSubtitleColor: "subtitle",
  lookBackground: "ground",
  lookGradientFrom: "ground",
  lookGradientTo: "ground",
  lookBorderColor: "border",
  lookHoverColor: "ground",
} as const satisfies Readonly<Record<string, "own" | "title" | "subtitle" | "ground" | "border">>;

/** What colour field `field` colours, as {@link COLOUR_FIELDS} says; nothing for another field. */
const colouredBy = (field: string) =>
  Object.hasOwn(COLOUR_FIELDS, field)
    ? COLOUR_FIELDS[field as keyof typeof COLOUR_FIELDS]
    : undefined;

/**
 * Whether colour field `field` colours a ground, not a mark on one (#2946): one of the person's
 * colours is drawn there as chosen, in reversed sections too.
 */
export const isGroundField = (field: string): boolean => colouredBy(field) === "ground";

/** What {@link colourUseOf} reads of a component, as data. */
type Coloured = Hiding & {
  readonly graphic?: true | undefined;
  readonly textStyle?:
    | TextStyle
    | { readonly field: string; readonly styles: Readonly<Record<string, TextStyle>> }
    | undefined;
  readonly mainHeading?: { readonly field: string } | undefined;
  readonly subtitleField?: string | undefined;
};

/** What a colour is used for, and so how much contrast it needs. */
export type ColourUse = {
  /** A drawing, not text: graphics need 3:1 (WCAG 1.4.11, #670). */
  readonly graphic: boolean;
  /** The text styles the text in it is set in, one for each device asked of that they differ on; none unknown. */
  readonly styles: readonly TextStyle[];
};

type Values = Readonly<Record<string, unknown>>;

/** A size as `device` has it, or as each device does. */
const sizesOn = (size: unknown, device: Breakpoint | undefined): readonly unknown[] =>
  device === undefined
    ? onEachDevice(size)
    : [resolveResponsive(size as Responsive<unknown>, device)];

/**
 * The text styles `component`'s text is set in with `values` (#670), on `device` or on them all: one, or
 * one for each device its field's value differs on; none for a component that declares none.
 */
function textStylesIn(
  component: Pick<Coloured, "textStyle">,
  values: Values,
  device: Breakpoint | undefined,
): TextStyle[] {
  const { textStyle } = component;
  if (textStyle === undefined) return [];
  if (typeof textStyle === "string") return [textStyle];
  const styles = sizesOn(values[textStyle.field], device).flatMap((one) =>
    typeof one === "string" && Object.hasOwn(textStyle.styles, one) ? [textStyle.styles[one]] : [],
  );
  return [...new Set(styles.filter((style) => style !== undefined))];
}

/** The text styles a size of the Appearance group's gives text, `own` where it leaves it. */
function sizedAs(sizes: readonly unknown[], own: TextStyle): TextStyle[] {
  return [...new Set(sizes.map((one) => TEXT_STYLES.find((style) => style === one) ?? own))];
}

/**
 * What colour field `field` of `component` colours with `own`, its values over its kind's look,
 * and its kind's defaults for the rest (#2945): the Edit panel's warning and Site Check's rule both
 * ask this, so they measure the same fields and ask the same contrast of each. Nothing for a colour
 * that's neither text nor a drawing, or for the subtitle of a section that draws none: it has none,
 * or its values leave it out (its switch is off, #2966).
 *
 * A section's title is an H2, or an H1 where it writes the page's main heading (the Hero's), and
 * its subtitle is body text, each unless the section's own text size says otherwise. Latest posts
 * draws its title as an H1 on the Blog's own pages, which the export makes: it's held to an H2's.
 *
 * Sized as on `device`; on every device, the smallest deciding, while not given.
 */
export function colourUseOf(
  component: Coloured | undefined,
  field: string,
  own: Values,
  device?: Breakpoint,
): ColourUse | undefined {
  const use = colouredBy(field);
  if (use === undefined || use === "ground" || use === "border") return undefined;
  const values = { ...component?.defaults, ...own };
  switch (use) {
    case "own":
      return {
        graphic: component?.graphic === true,
        styles: component === undefined ? [] : textStylesIn(component, values, device),
      };
    case "title":
      return {
        graphic: false,
        styles: sizedAs(
          sizesOn(values.lookSize, device),
          component?.mainHeading?.field === "title" ? "h1" : "h2",
        ),
      };
    case "subtitle":
      return component?.subtitleField === undefined ||
        hiddenFieldsOf(component, values).has(component.subtitleField)
        ? undefined
        : { graphic: false, styles: sizedAs(sizesOn(values.lookSubtitleSize, device), "body") };
  }
}
