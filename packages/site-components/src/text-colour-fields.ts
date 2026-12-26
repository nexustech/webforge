import {
  isResponsiveValue,
  type Responsive,
  resolveResponsive,
  TEXT_STYLES,
  type TextStyle,
} from "@webforge/model";

/**
 * Every colour field a component of Webforge's has, by name, and what it colours (#2945): the
 * element's own text, or its drawing on a graphic component (an Icon, Social links); a section's
 * title; its subtitle; or neither, for a background, a gradient's ends or a border. A test walks
 * the library and fails on a colour field missing here, so a new one has to choose. A site's own
 * components can't have a colour field.
 *
 * `lookHoverColor` is a background's too. Text on a hovered background isn't measured.
 */
export const COLOUR_FIELDS = {
  color: "own",
  lookColor: "own",
  lookTitleColor: "title",
  lookSubtitleColor: "subtitle",
  lookBackground: "neither",
  lookGradientFrom: "neither",
  lookGradientTo: "neither",
  lookBorderColor: "neither",
  lookHoverColor: "neither",
} as const satisfies Readonly<Record<string, "own" | "title" | "subtitle" | "neither">>;

/** What {@link colourUseOf} reads of a component, as data. */
type Coloured = {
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
  /** The text styles the text in it is set in, one for each device they differ on; none unknown. */
  readonly styles: readonly TextStyle[];
};

type Values = Readonly<Record<string, unknown>>;

/** `value`, set once or per device, as each device has it. */
const onEachDevice = (value: unknown): readonly unknown[] =>
  isResponsiveValue(value as Responsive<unknown>)
    ? (["desktop", "tablet", "mobile"] as const).map((device) =>
        resolveResponsive(value as Responsive<unknown>, device),
      )
    : [value];

/**
 * The text styles `component`'s text is set in with `values` (#670): one, or one for each device
 * its field's value differs on; none for a component that declares none.
 */
function textStylesIn(component: Pick<Coloured, "textStyle">, values: Values): TextStyle[] {
  const { textStyle } = component;
  if (textStyle === undefined) return [];
  if (typeof textStyle === "string") return [textStyle];
  const styles = onEachDevice(values[textStyle.field]).flatMap((one) =>
    typeof one === "string" && Object.hasOwn(textStyle.styles, one) ? [textStyle.styles[one]] : [],
  );
  return [...new Set(styles.filter((style) => style !== undefined))];
}

/** The text styles a size of the Appearance group's gives text, `own` where it leaves it. */
function sizedAs(size: unknown, own: TextStyle): TextStyle[] {
  return [
    ...new Set(onEachDevice(size).map((one) => TEXT_STYLES.find((style) => style === one) ?? own)),
  ];
}

/**
 * What colour field `field` of `component` colours with `values`, its own over its kind's look and
 * its defaults (#2945): the Edit panel's warning and Site Check's rule both ask this, so they
 * measure the same fields and ask the same contrast of each. Nothing for a colour that's neither
 * text nor a drawing, or for the subtitle of a section that draws none.
 *
 * A section's title is an H2, or an H1 where it writes the page's main heading (the Hero's), and
 * its subtitle is body text, each unless the section's own text size says otherwise. Latest posts
 * draws its title as an H1 on the Blog's own pages, which the export makes: it's held to an H2's.
 */
export function colourUseOf(
  component: Coloured | undefined,
  field: string,
  values: Values,
): ColourUse | undefined {
  const use = Object.hasOwn(COLOUR_FIELDS, field)
    ? COLOUR_FIELDS[field as keyof typeof COLOUR_FIELDS]
    : "neither";
  switch (use) {
    case "own":
      return {
        graphic: component?.graphic === true,
        styles: component === undefined ? [] : textStylesIn(component, values),
      };
    case "title":
      return {
        graphic: false,
        styles: sizedAs(values.lookSize, component?.mainHeading?.field === "title" ? "h1" : "h2"),
      };
    case "subtitle":
      return component?.subtitleField === undefined
        ? undefined
        : { graphic: false, styles: sizedAs(values.lookSubtitleSize, "body") };
    case "neither":
      return undefined;
  }
}
