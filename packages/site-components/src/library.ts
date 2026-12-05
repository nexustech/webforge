import { siteTextFor } from "@webforge/i18n/site-text";
import {
  BOX_SIDES,
  type BoxSide,
  type BoxSize,
  type Breakpoint,
  bindingOf,
  formatColorRef,
  hasLink,
  type ImageValue,
  type ItemValue,
  isNodeDoc,
  isResponsiveValue,
  itemBindingOf,
  type LinkValue,
  linkValueSchema,
  type NodeDoc,
  parseColorRef,
  type Responsive,
  resolveResponsive,
  responsiveBoxOf,
  type SpacingToken,
  storedAdvancedSchema,
  type TextStyle,
  valuesWithLook,
} from "@webforge/model";
import { cloneElement, createElement, isValidElement, type ReactNode } from "react";
import { hasElementRoot } from "./column-form.js";
import { isDocumentPath } from "./document-path.js";
import { countOfType } from "./held-once.js";
import { hiddenFieldsOf, type ShownAtLeast } from "./hidden-fields.js";
import type { MainHeading } from "./main-heading.js";
import type { PictureBehind } from "./picture-behind.js";
import type {
  BehaviourName,
  ComponentPlace,
  FieldDef,
  FieldSite,
  RenderContext,
  SlotComponent,
} from "./schema.js";

/** The context on the editor canvas: no site navigation, links go nowhere, no images yet. */
export const EDITOR_RENDER_CONTEXT: RenderContext = {
  // The site's labels in English, until Site Settings give its language.
  siteText: siteTextFor(undefined),
  navigation: [],
  link: () => "#",
  href: () => "#",
  image: () => null,
  setting: () => undefined,
};

/** Props a component's `render` receives. */
export type ComponentRenderProps = {
  readonly id: string;
  /** Field values by field name. Inline-editable text arrives as a ready-to-render node. */
  readonly values: Readonly<Record<string, unknown>>;
  /** Slot fields, rendered as components that show their content (see {@link SlotComponent}). */
  readonly slots: Readonly<Record<string, SlotComponent>>;
  readonly context: RenderContext;
};

/** A section or element users can add to a page. */
export type ComponentDef = {
  /** Display name, already translated (glossary terms: "Heading", "Section"). */
  readonly label: string;
  /** Where it goes; an element when left out. */
  readonly place?: ComponentPlace;
  /** Its group in the Add panel, already translated ("Heroes", "Text"). */
  readonly category?: string;
  /**
   * Offered in the Add panel in Advanced mode only (F-ED-11), as Custom Code is. One already on a
   * page shows, and can be selected and edited, in either mode.
   */
  readonly advancedOnly?: true;
  /**
   * The same component with some values set, each offered in the Add panel as an entry of its own
   * (2.11): the Booking button is a Button reading "Book now" (F-CM-7). Placing one places this
   * component, so it edits and exports as any other.
   */
  readonly presets?: readonly {
    /** Unique among this component's presets: "booking". */
    readonly id: string;
    /** Its name in the Add panel, already translated ("Booking button"). */
    readonly label: string;
    /** What it sets over the component's defaults. */
    readonly values: Readonly<Record<string, unknown>>;
  }[];
  /** Set on a section {@link defineSection} framed: every section is (2.19). */
  readonly framed?: true;
  readonly fields: Readonly<Record<string, FieldDef>>;
  readonly defaults: Readonly<Record<string, unknown>>;
  /**
   * The fields each layout variant doesn't use (#311), by the variant's value: the Edit panel
   * hides them while it is chosen ({@link fieldsHiddenBy}). Their values stay in the document.
   */
  readonly variantHides?: Readonly<Record<string, readonly string[]>>;
  /**
   * Fields shown only while a number field, its own or its parent's, is at least some number
   * (6.16c): a Table's headings past its Columns, and its rows' cells. Hidden, they keep their
   * values; the Edit panel, the catalogue as data and Site Check read it ({@link fieldsHiddenBy}),
   * and the component draws only those shown.
   */
  readonly shownAtLeast?: Readonly<Record<string, ShownAtLeast>>;
  /**
   * The fields its column form doesn't use (HF-4, 5.39): a section's frame and its layout, which a
   * section drawn in a Footer column leaves out ({@link defineSection} sets them). Hidden there,
   * they keep their values ({@link fieldsHiddenBy}).
   */
  readonly columnHides?: readonly string[];
  /**
   * The text colour a section's frame draws by itself, from its values (#544): a colour ref, such
   * as a Call to action Banner's `neutral-content`, or `undefined` for the page's own. The check of
   * its text over a background image's overlay (2.26) reads it against that.
   */
  readonly sectionText?: (values: Readonly<Record<string, unknown>>) => string | undefined;
  /**
   * The theme colour a section's frame fills it with, from its values: a colour role, such as a
   * Hero's `base-200` beside its picture, or `undefined` for none, where the page's shows. A Header
   * joined to the section reads it (HH-1): on the page's own colours, it keeps its band.
   */
  readonly sectionGround?: (values: Readonly<Record<string, unknown>>) => string | undefined;
  /**
   * Whether a section with `values` fills the window's height (a Hero at _Whole screen_, HH-4): as
   * a page's first section under a Header with its own band, it leaves the Header's room
   * (`RenderContext.belowHeader`).
   */
  readonly fillsWindow?: (values: Readonly<Record<string, unknown>>) => boolean;
  readonly render: (props: ComponentRenderProps) => ReactNode;
  /**
   * Scripts the exported site must include when this component is used: always, or as its values
   * (with its defaults) ask (a Header's `sticky` behaviour only when it is sticky).
   */
  readonly behaviours?:
    | readonly BehaviourName[]
    | ((values: Readonly<Record<string, unknown>>) => readonly BehaviourName[]);
  /**
   * The theme's text style its text is set in (h1–h6, body, small), from its values with their
   * defaults; none for a component without text of its own. Sets how much contrast a colour on it
   * needs (WCAG AA's large text, 1.37).
   */
  readonly textStyle?: (values: Readonly<Record<string, unknown>>) => TextStyle | undefined;
  /**
   * Set on a component whose colour colours a drawing, not text (an Icon, Social links' logos):
   * WCAG AA asks 3:1 of graphics (1.4.11), not text's 4.5:1, so the colour field and Site Check
   * measure it as one (#670).
   */
  readonly graphic?: true;
  /**
   * The pictures it draws behind its content (#670): a section's background image (2.26), which
   * {@link defineSection} adds, and a Hero's image in its background layout. Text on one isn't
   * measured for contrast, as a picture's colours can't be known ({@link drawsPictureBehind}).
   */
  readonly pictureBehind?: readonly PictureBehind[];
  /**
   * The theme's corner token its own corners come from while its Appearance leaves them to the
   * theme: `field` for a Button (daisyUI's buttons and fields), `box` for a section. None where no
   * one token decides them. The Edit panel names it (3.12, CT-3).
   */
  readonly themeCorners?: "box" | "field";
  /**
   * How it writes the page's main heading, `<h1>` (#982): Site Check counts one per page by it.
   * None for a component that writes none.
   */
  readonly mainHeading?: MainHeading;
  /**
   * The field its title is in, which `SectionTitle` draws: a titled section's `title`, set by
   * `defineSection`. On a page with no main heading of its own, the first section with a title
   * writes it as the page's `<h1>` (#1173, `pageHeadings`). None for a component without one, or
   * with a main heading of its own (a Hero).
   */
  readonly titleField?: string;
  /**
   * Nothing in it writes the page's main heading (`pageHeadings`): a Footer column (5.39), whose
   * large Heading is an `<h2>` at the same size. What it holds draws so through
   * `FooterColumnContext`.
   */
  readonly noMainHeading?: true;
  /**
   * Props over its `defaults` that a preview of it draws (the Add panel's, #1175), never placed on
   * a page: what it shows once filled in where its defaults leave it empty, such as a Gallery's
   * images. Each slot's nodes need ids of their own.
   */
  readonly sample?: Readonly<Record<string, unknown>>;
  /**
   * Its place on Theme Studio's sample page (CT-11, #982), from 1: the sections that between them
   * show every colour role, text style, button and card.
   */
  readonly studioSample?: number;
  /**
   * On a site it stays in the screen's corner at its own size (`pinned`, set by the export),
   * whatever its place (#1725): a preview of the library's section draws it at its own size, as an
   * element, not as a page scaled down to the preview's width. A shared copy of it, a section of
   * the person's own, is still drawn as a page. The Contact buttons.
   */
  readonly floats?: true;
  /**
   * The theme's controls Theme Studio shows with it (#982): `buttons`, the buttons' tokens beside
   * its look; `cardStyle`, it's the section drawn for the theme's card style.
   */
  readonly themeControls?: readonly ThemeControl[];
};

/** One of {@link ComponentDef}'s `themeControls`. */
export type ThemeControl = "buttons" | "cardStyle";

/**
 * The class that gives an element the colour a colour field stores (1.37, ADR 0009): `prefix` and
 * the colour ref, `text-primary-300/80` or `bg-[#1f6feb]/50`. None for `default` (the element's
 * own colour) or anything that isn't a colour ref, so nothing else can reach a class.
 */
export function colorClass(
  prefix: "text" | "bg" | "border" | "from" | "to",
  value: unknown,
): string {
  if (typeof value !== "string" || value === "default") return "";
  const parsed = parseColorRef(value);
  return parsed === undefined ? "" : `${prefix}-${formatColorRef(parsed)}`;
}

/**
 * The text styles `node`'s text is set in, one for each device its values differ on (a size set per
 * device, F-ED-4), else just one; none for a component that declares none. A value it doesn't set
 * is its kind's look in the theme's `looks` (3.12), else its default.
 */
export function textStylesOf(
  node: NodeDoc,
  library: ComponentLibrary,
  looks?: RenderContext["looks"],
): TextStyle[] {
  const def = library.components[node.type];
  if (def?.textStyle === undefined) return [];
  const values: Readonly<Record<string, unknown>> = {
    ...def.defaults,
    ...withLook(node.props, node.type, looks),
  };
  const responsive = Object.values(values).some((value) => isResponsiveValue(value));
  const devices: readonly Breakpoint[] = responsive ? ["desktop", "tablet", "mobile"] : ["desktop"];
  const styles = devices.map((device) =>
    def.textStyle?.(
      Object.fromEntries(
        Object.entries(values).map(([name, value]) => [name, resolveResponsive(value, device)]),
      ),
    ),
  );
  return [...new Set(styles.filter((style) => style !== undefined))];
}

// Set once or per device (F-ED-4): whether a value is one that `on` accepts on any device.
export { onAnyDevice } from "./hidden-fields.js";
// Whether a component draws a picture behind its content, with some values (#670).
export { drawsPictureBehind } from "./picture-behind.js";

/**
 * The fields `def`'s chosen layout doesn't use (#311), or its values or `site` don't (a field's
 * `shownWhen`), from its `values` (with its defaults): the Edit panel hides them, and shows them
 * again with their values once they are used. Without `site`, as on a site whose menu links to no
 * section; without its `parent`, a field shown by its parent's values shows.
 */
export function fieldsHiddenBy(
  def: Pick<ComponentDef, "variantHides" | "shownAtLeast" | "columnHides"> & {
    readonly fields?: ComponentDef["fields"];
  },
  values: Readonly<Record<string, unknown>>,
  site: FieldSite = { menuLinksToSections: false },
): ReadonlySet<string> {
  // The rule Site Check and the catalogue as data read too (#670).
  const hidden = hiddenFieldsOf(def, values, site.parent);
  // A field shown only with some values (3.19), an Image's Height, or on some sites (5.10b).
  for (const [name, field] of Object.entries(def.fields ?? {})) {
    if (field.shownWhen?.(values, site) === false) hidden.add(name);
  }
  return hidden;
}

/**
 * `values`, an element of kind `type`'s own, over the theme's look for its kind (3.12, CT-1): each
 * field it doesn't set itself takes the look's value; one it sets, even to the theme's (`default`),
 * keeps it. The same values on the canvas and in the export, so both draw an item alike.
 */
export function withLook<Values extends Readonly<Record<string, unknown>>>(
  values: Values,
  type: string,
  looks: RenderContext["looks"],
): Values {
  return valuesWithLook(values, looks?.[type]);
}

/** The components available on the canvas and in exported sites, by component type. */
export type ComponentLibrary = {
  readonly components: Readonly<Record<string, ComponentDef>>;
};

/**
 * A text field's content: the Site Settings value it is bound to (1.17), the field of the item
 * the page is (6.10a), else its own text. An empty binding shows the context's hint on the canvas
 * and nothing in the export. On a page that isn't an item, an item binding shows the own text.
 */
export function boundText<Values extends Readonly<Record<string, unknown>>>(
  values: Values,
  name: keyof Values & string,
  context: RenderContext,
): ReactNode {
  const field = itemBindingOf(values.bindings, name);
  if (field !== undefined && context.item !== undefined) {
    const value = context.item(field);
    const shown = value === undefined ? null : itemText(value, context.language);
    return shown ?? context.emptyItem?.(field) ?? null;
  }
  const key = bindingOf(values.bindings, name);
  if (key === undefined) {
    return textValue(values[name]);
  }
  return context.setting(key) ?? context.emptySetting?.(key) ?? null;
}

/**
 * {@link boundText} as plain text, for an attribute such as alt text: the item's field it is bound
 * to (a date as stored), the Site Settings value, else its own text; "" for none, an empty binding
 * included.
 */
export function boundString<Values extends Readonly<Record<string, unknown>>>(
  values: Values,
  name: keyof Values & string,
  context: RenderContext,
): string {
  const field = itemBindingOf(values.bindings, name);
  if (field !== undefined && context.item !== undefined) {
    const value = context.item(field);
    if (value?.kind === "text") return value.text;
    if (value?.kind === "date") return value.date;
    if (value?.kind === "tags") return value.tags.map((tag) => tag.name).join(", ");
    return "";
  }
  const key = bindingOf(values.bindings, name);
  return key === undefined ? stringValue(values[name]) : (context.setting(key) ?? "");
}

/**
 * An image field's picture: the item's it is bound to (6.10a), else its own. On a page that isn't
 * an item, the own one; on an item without that picture, none, so the context's empty image shows.
 */
export function boundImage<Values extends Readonly<Record<string, unknown>>>(
  values: Values,
  name: keyof Values & string,
  context: RenderContext,
): ImageValue | undefined {
  const field = itemBindingOf(values.bindings, name);
  const own = values[name] as ImageValue | undefined;
  if (field === undefined || context.item === undefined) return own;
  const value = context.item(field);
  return value?.kind === "image" ? { mediaId: value.mediaId } : undefined;
}

/**
 * `date`, `YYYY-MM-DD`, as `language` writes a day in full: "10 November 2026". As stored when
 * there is no language, or one the browser or Node doesn't know.
 */
export function dateText(date: string, language: string | undefined): string {
  if (language === undefined) return date;
  try {
    return new Intl.DateTimeFormat(language, { dateStyle: "long", timeZone: "UTC" }).format(
      new Date(`${date}T00:00:00Z`),
    );
  } catch {
    return date;
  }
}

/** What an item's field shows as text: a date in a `<time>`; nothing for a picture. */
function itemText(value: ItemValue, language: string | undefined): ReactNode {
  switch (value.kind) {
    case "text":
      return value.text;
    case "date":
      return createElement("time", { dateTime: value.date }, dateText(value.date, language));
    case "image":
      return null;
    case "tags":
      return value.tags.map((tag) => tag.name).join(", ");
  }
}

/** Narrows a text field value for rendering: strings, numbers and elements pass, others are empty. */
export function textValue(value: unknown): ReactNode {
  if (typeof value === "string" || typeof value === "number" || isValidElement(value)) {
    return value;
  }
  return null;
}

/** Narrows a plain-text value (e.g. a link target or alt text) to a string. */
export function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** The attributes of an `<a>` for a link field's value. */
export type LinkAttributes = {
  readonly href: string;
  readonly target?: "_blank";
  readonly rel?: "noopener";
  /** A document saved rather than opened (1.28). */
  readonly download?: "";
};

/**
 * The `href` (and `target`/`rel` for a new tab, `download` for a document to save) of a link
 * field's value: a `LinkValue`, or a page path or web address typed as text before link fields
 * (older sites). No value links to `#`.
 */
export function linkAttributes(value: unknown, context: RenderContext): LinkAttributes {
  const link = linkValueSchema.safeParse(value);
  if (link.success) {
    const href = context.href(link.data);
    return {
      href,
      ...(link.data.newTab === true ? { target: "_blank", rel: "noopener" } : {}),
      // Only on the document's own file: a deleted one links to `#`, which mustn't be saved.
      ...(link.data.kind === "file" && link.data.download === true && isDocumentPath(href)
        ? { download: "" }
        : {}),
    };
  }
  const text = stringValue(value);
  return { href: text === "" ? "#" : context.link(text) };
}

/** A link field's value, if it holds one. */
export function linkValue(value: unknown): LinkValue | undefined {
  const link = linkValueSchema.safeParse(value);
  return link.success ? link.data : undefined;
}

/** Narrows a select field value to one of `options`, falling back to the first. */
export function optionValue<T extends string>(value: unknown, options: readonly [T, ...T[]]): T {
  return options.find((option) => option === value) ?? options[0];
}

/** Where each device's classes start, mobile first: Tablet from `md`, Desktop from `lg`. */
const BREAKPOINT_PREFIX: readonly (readonly [Breakpoint, string])[] = [
  ["mobile", ""],
  ["tablet", "md:"],
  ["desktop", "lg:"],
];

/**
 * The classes for a value that may differ per device (F-ED-4), mobile first: the Mobile value's
 * classes as they are, then Tablet's with `md:` and Desktop's with `lg:` where they differ from the
 * device before. A plain value gives its classes alone. `classesFor` maps one value to its
 * classes, e.g. a padding token to `py-16`; it must give every value classes of its own
 * (`space-y-0` for none, not nothing), so a larger device can undo a smaller one's.
 */
export function responsiveClasses<T>(
  value: Responsive<T>,
  classesFor: (value: T) => string,
): string {
  if (!isResponsiveValue(value)) {
    return classesFor(value);
  }
  const parts: string[] = [];
  let previous: string | undefined;
  for (const [breakpoint, prefix] of BREAKPOINT_PREFIX) {
    const classes = classesFor(resolveResponsive(value, breakpoint));
    if (classes !== previous) {
      parts.push(
        ...classes
          .split(/\s+/)
          .filter((name) => name !== "")
          .map((name) => `${prefix}${name}`),
      );
    }
    previous = classes;
  }
  return parts.join(" ");
}

/** Tailwind spacing units of each token (C4): padding and margin have scales of their own. */
const BOX_UNITS: Readonly<Record<"p" | "m", Readonly<Record<SpacingToken, number>>>> = {
  p: { none: 0, s: 8, m: 16, l: 24, xl: 32 },
  m: { none: 0, s: 4, m: 8, l: 16, xl: 24 },
};

/** How many CSS pixels each token of `property` is, as {@link boxClasses} styles it. */
export function boxTokenPixels(
  property: "padding" | "margin",
): Readonly<Record<SpacingToken, number>> {
  const units = BOX_UNITS[property === "padding" ? "p" : "m"];
  return Object.fromEntries(
    Object.entries(units).map(([token, size]) => [token, size * TAILWIND_UNIT_PX]),
  ) as Record<SpacingToken, number>;
}

/** CSS pixels per Tailwind spacing unit. */
const TAILWIND_UNIT_PX = 4;

/** A box's sides in pairs, with their class names: left and right (`px-`), then top and bottom. */
const BOX_AXES = [
  ["x", ["left", "l"], ["right", "r"]],
  ["y", ["top", "t"], ["bottom", "b"]],
] as const;

/** The variant for a run of devices, smallest first: `max-md:` for Mobile alone, and so on. */
const DEVICE_RANGE: Readonly<Record<string, string>> = {
  mobile: "max-md:",
  tablet: "md:max-lg:",
  desktop: "lg:",
  "mobile tablet": "max-lg:",
  "tablet desktop": "md:",
  "mobile tablet desktop": "",
};

/**
 * Every class {@link boxClasses} can give, with the sizes the site's components use for sides left
 * unset. The canvas compiles them all (1.32), so a size dragged to with a spacing handle is styled
 * at once rather than once the canvas's CSS is compiled again; the export compiles only those used.
 */
export const BOX_CLASS_SAFELIST: readonly string[] = (() => {
  const sizes = [...new Set([...Object.values(BOX_UNITS.p), ...Object.values(BOX_UNITS.m), 4])];
  const prefixes = new Set([
    ...BREAKPOINT_PREFIX.map(([, prefix]) => prefix),
    ...Object.values(DEVICE_RANGE),
  ]);
  return [...prefixes].flatMap((prefix) => [
    ...(["p", "m"] as const).flatMap((kind) =>
      ["x", "y", "t", "r", "b", "l"].flatMap((side) =>
        sizes.map((size) => `${prefix}${kind}${side}-${size}`),
      ),
    ),
    // A joined Header's first section (HH-1), which a page's content gets as it changes.
    ...sizes.map((size) => `${prefix}${underHeaderPadding(unitsLength(size))}`),
    `${prefix}pt-(--wf-header-h)`,
  ]);
})();

/**
 * The top padding of the section a Header is joined to (HH-1): its own, `length`, and the Header's
 * height, `--wf-header-h`, which the Header gives the page (an estimate for its layout, then its
 * real height once the page's script runs), so the section's title is never under the menu.
 */
function underHeaderPadding(length: string): string {
  return `pt-[calc(var(--wf-header-h)+${length})]`;
}

/**
 * The joined-Header top padding (HH-1) of each px top padding among `classes` (C4a): what the section
 * a Header is joined to has where `classes` were drawn with no section joined, as the canvas collects
 * them. A top in px has no class in {@link BOX_CLASS_SAFELIST}, so the canvas compiles these with
 * the site's own; a section's device prefixes are the same joined or not.
 */
export function underHeaderPxClasses(classes: Iterable<string>): string[] {
  const found = new Set<string>();
  for (const name of classes) {
    const top = /^((?:[a-z-]+:)*)p[ty]-\[(\d+)px\]$/.exec(name);
    if (top !== null) found.add(`${top[1]}${underHeaderPadding(`${top[2]}px`)}`);
  }
  return [...found];
}

/**
 * Where Tailwind's `md:` and `lg:` start ({@link BREAKPOINT_PREFIX}), as its compiled CSS has them:
 * the themes' phone width, then a desktop's.
 */
const BREAKPOINT_START: Readonly<Record<Exclude<Breakpoint, "mobile">, string>> = {
  tablet: "48rem",
  desktop: "64rem",
};

/** Each device's own widths, as a media query: the canvas shows one device at a time. */
const DEVICE_MEDIA: Readonly<Record<Breakpoint, string>> = {
  mobile: `(width < ${BREAKPOINT_START.tablet})`,
  tablet: `(width >= ${BREAKPOINT_START.tablet}) and (width < ${BREAKPOINT_START.desktop})`,
  desktop: `(width >= ${BREAKPOINT_START.desktop})`,
};

/** The devices each prefix {@link boxClasses} gives applies on, smallest first. */
const PREFIX_DEVICES: ReadonlyMap<string, readonly Breakpoint[]> = new Map(
  Object.entries(DEVICE_RANGE).map(([run, prefix]) => [prefix, run.split(" ") as Breakpoint[]]),
);

/** Each side's letter in a class, and the pair it belongs to (`x` or `y`). */
const SIDE_CLASS: Readonly<Record<BoxSide, { readonly short: string; readonly axis: string }>> = {
  top: { short: "t", axis: "y" },
  right: { short: "r", axis: "x" },
  bottom: { short: "b", axis: "y" },
  left: { short: "l", axis: "x" },
};

/** The sides each letter after `p` or `m` sets. */
const LETTER_SIDES: Readonly<Record<string, readonly BoxSide[]>> = {
  t: ["top"],
  r: ["right"],
  b: ["bottom"],
  l: ["left"],
  x: ["left", "right"],
  y: ["top", "bottom"],
};

/** `name` as a CSS class selector, each character a class name can't hold as it is escaped. */
function classSelector(name: string): string {
  return `.${name.replace(/[^a-zA-Z0-9_-]/g, (character) => `\\${character}`)}`;
}

/**
 * The CSS of each px side among `classes` (C4a), as Tailwind compiles it, for the canvas to show
 * at once while its CSS is compiled again (#1944): a px side's class isn't in
 * {@link BOX_CLASS_SAFELIST}, and once its old size's class is gone the side would have no padding
 * or margin until the compile. Other classes are left out; "" when none is a px side.
 *
 * Laid over the compiled CSS, in its `utilities` layer, it must give each element what the compiled
 * CSS will. A rule written later wins over the compiled ones, so each class's rule is written for
 * each side and each device it applies on, and on a larger device only where the element has no
 * class of that device for the side: in `pt-16 md:pt-[13px] lg:pt-20`, Desktop keeps `lg:pt-20`.
 * Only the mobile-first chain {@link boxClasses} gives a side every device sizes has such classes:
 * a side's device ranges (`max-md:`, `md:max-lg:`, or `md:` for Tablet and Desktop) never overlap.
 * The test is a class name's start, so a range's `max-lg:pt-` is never taken for `lg:pt-`.
 */
export function boxPxRules(classes: Iterable<string>): string {
  const rules: string[] = [];
  for (const name of new Set(classes)) {
    const side =
      /^((?:[a-z-]+:)*)([pm])([trblxy])-\[(\d+(?:\.\d+)?)px\]$/.exec(name) ??
      /^((?:[a-z-]+:)*)(p)(t)-\[calc\(var\(--wf-header-h\)\+(\d+(?:\.\d+)?)px\)\]$/.exec(name);
    const devices = PREFIX_DEVICES.get(side?.[1] ?? "-");
    if (side === null || devices === undefined) continue;
    const [, , kind = "", letter = "", px = ""] = side;
    const property = kind === "p" ? "padding" : "margin";
    const value = name.includes("calc(") ? `calc(var(--wf-header-h) + ${px}px)` : `${px}px`;
    for (const each of LETTER_SIDES[letter] ?? []) {
      const { short, axis } = SIDE_CLASS[each];
      for (const [index, device] of devices.entries()) {
        // The classes of the devices after the prefix's first, up to this one, that set the side.
        const larger = BREAKPOINT_PREFIX.filter(([breakpoint]) =>
          devices.slice(1, index + 1).includes(breakpoint),
        ).flatMap(([, prefix]) =>
          [short, axis].flatMap((letters) => [
            `[class^="${prefix}${kind}${letters}-"]`,
            `[class*=" ${prefix}${kind}${letters}-"]`,
          ]),
        );
        const selector = `${classSelector(name)}${larger.length === 0 ? "" : `:not(${larger.join(", ")})`}`;
        rules.push(
          `  @media ${DEVICE_MEDIA[device]} {`,
          `    ${selector} {`,
          `      ${property}-${each}: ${value};`,
          "    }",
          "  }",
        );
      }
    }
  }
  if (rules.length === 0) return "";
  return [
    "/* The px sides the canvas's CSS has no rule for yet, until it's compiled again (#1944). */",
    "@layer utilities {",
    ...rules,
    "}",
    "",
  ].join("\n");
}

/** `units` Tailwind spacing units as a CSS length. A declaration: the safelist above uses it. */
function unitsLength(units: number): string {
  return `var(--spacing)*${units}`;
}

/**
 * One side's size in a class: its value after `pt-` and the length it is. A size or a default is
 * Tailwind units (`16`); px, typed in Advanced mode, is Tailwind's arbitrary value (`[13px]`, C4a),
 * which the export compiles as it compiles every class its pages use, readable as the rest.
 */
type SideClass = { readonly value: string; readonly length: string };

function sideClass(
  size: BoxSize | undefined,
  units: Readonly<Record<SpacingToken, number>>,
  fallback: number | undefined,
): SideClass | undefined {
  if (typeof size === "number") return { value: `[${size}px]`, length: `${size}px` };
  const count = size === undefined ? fallback : units[size];
  return count === undefined ? undefined : { value: `${count}`, length: unitsLength(count) };
}

/**
 * The classes for a `box` field (1.32): `pl-`, `pr-`, `pt-` and `pb-` (or `m…` for margin), as
 * `px-` or `py-` where the two sides are the same.
 * - `defaults` gives a side left unset its Tailwind units, e.g. `{ top: 16, bottom: 16 }` for
 *   `py-16`. A side set in px gets an arbitrary value, `pt-[13px]` (C4a). A side with no default
 *   gets no class, so it keeps the spacing around it: an element's margin is otherwise its
 *   section's space between elements.
 * - `sides` limits the sides read, e.g. top and bottom for a margin whose sides are `auto`.
 *
 * - `underHeader` adds the Header's height to the top padding, for the section a Header is joined
 *   to (HH-1, {@link underHeaderPadding}).
 *
 * The classes of a value set per device are mobile first, like {@link responsiveClasses}, while
 * every device gives each side a class. Otherwise each device's classes apply on that device only
 * (`max-md:`, `md:max-lg:`, `lg:`), so a side unset on one device needs no class there.
 */
export function boxClasses(
  value: unknown,
  property: "padding" | "margin",
  defaults: Partial<Record<BoxSide, number>> = {},
  sides: readonly BoxSide[] = BOX_SIDES,
  underHeader = false,
): string {
  const kind = property === "padding" ? "p" : "m";
  const units = BOX_UNITS[kind];
  const stored = responsiveBoxOf(value);
  const parts: string[] = [];
  for (const [axis, ...pair] of BOX_AXES) {
    const read = pair.filter(([side]) => sides.includes(side));
    let complete = true;
    const perDevice = BREAKPOINT_PREFIX.map(([breakpoint, prefix]) => {
      const box = resolveResponsive(stored, breakpoint);
      const sizes = read.map(([side, short]) => {
        const size = sideClass(box[side], units, defaults[side]);
        if (size === undefined) complete = false;
        return [short, size] as const;
      });
      const [first, second] = sizes;
      const plusHeader = underHeader && kind === "p" && axis === "y";
      const classes =
        sizes.length === 2 &&
        first?.[1] !== undefined &&
        first[1].value === second?.[1]?.value &&
        !plusHeader
          ? [`${kind}${axis}-${first[1].value}`]
          : sizes.flatMap(([short, size]) =>
              size === undefined
                ? []
                : [
                    plusHeader && short === "t"
                      ? underHeaderPadding(size.length)
                      : `${kind}${short}-${size.value}`,
                  ],
            );
      return { breakpoint, prefix, classes, joined: classes.join(" ") };
    });
    if (complete) {
      let previous: string | undefined;
      for (const { prefix, classes, joined } of perDevice) {
        if (joined !== previous) parts.push(...classes.map((name) => `${prefix}${name}`));
        previous = joined;
      }
      continue;
    }
    // Each run of devices with the same classes gets them for those devices only.
    let start = 0;
    for (const [index, device] of perDevice.entries()) {
      if (perDevice[index + 1]?.joined === device.joined) continue;
      const run = perDevice.slice(start, index + 1).map(({ breakpoint }) => breakpoint);
      const range = DEVICE_RANGE[run.join(" ")] ?? "";
      parts.push(...device.classes.map((name) => `${range}${name}`));
      start = index + 1;
    }
  }
  return parts.join(" ");
}

/**
 * How many elements each slot with a `max` holds in `nodes` and below, by `<node id> <slot>`, and,
 * past one, how many of each type its `once` names it holds, by `<node id> <slot> <type>`.
 */
function slotCounts(
  library: ComponentLibrary,
  nodes: readonly NodeDoc[],
  counts: Map<string, number> = new Map(),
): Map<string, number> {
  for (const node of nodes) {
    for (const [name, field] of Object.entries(library.components[node.type]?.fields ?? {})) {
      if (field.kind !== "slot") continue;
      const value = node.props[name];
      const children = Array.isArray(value) ? (value as NodeDoc[]) : [];
      if (field.max !== undefined && children.length > field.max) {
        const key = `${String(node.props.id)} ${name}`;
        counts.set(key, Math.max(counts.get(key) ?? 0, children.length));
      }
      for (const type of field.once ?? []) {
        const held = countOfType(children, type);
        if (held > 1) counts.set(`${String(node.props.id)} ${name} ${type}`, held);
      }
      slotCounts(library, children, counts);
    }
  }
  return counts;
}

/** Where {@link withSampleLinks} sends a sample's buttons: nowhere a preview goes. */
const SAMPLE_LINK: LinkValue = { kind: "url", href: "https://example.com" };

/**
 * `doc` with a link on each button that has none, its slots' elements too: for a sample drawn from
 * a kind's defaults, which have no link, as Theme Studio's sample page and Storybook's. A button
 * without one is left out of the export (#1256) and drawn greyed on the canvas, and a sample shows
 * the theme's buttons as they look on a site.
 */
export function withSampleLinks(library: ComponentLibrary, doc: NodeDoc): NodeDoc {
  const fields = library.components[doc.type]?.fields ?? {};
  const props: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(doc.props)) {
    props[key] = Array.isArray(value)
      ? value.map((item: unknown) => (isNodeDoc(item) ? withSampleLinks(library, item) : item))
      : value;
  }
  for (const [key, field] of Object.entries(fields)) {
    if (field.kind === "link" && field.button !== undefined && !hasLink(props[key])) {
      props[key] = SAMPLE_LINK;
    }
  }
  return { ...doc, props: { ...props, id: doc.props.id } };
}

/**
 * Whether `nodes`, or the elements in their slots, already hold more in a slot than its `max` (a
 * Columns of five, from an old file). A copy of them is refused like any add that overfills a slot,
 * with a message of its own: there's room where it goes, but it is over the limit itself (#384).
 */
export function holdsOverfullSlot(library: ComponentLibrary, nodes: readonly NodeDoc[]): boolean {
  return slotCounts(library, nodes).size > 0;
}

/**
 * Whether `after`, made from `before` by adding or moving elements, puts more in a slot than its
 * `max` (a Columns' four columns) and than the slot held before. Every way of adding or moving
 * elements refuses such a change: the Add panel, paste, duplicate, and drops on the canvas and in
 * Layers. Only the slots the change fills count, so a slot already over its `max` elsewhere on the
 * page (from an old file) neither blocks nor allows anything else (#375). A new element arriving
 * with a slot over its `max` (a pasted Columns of five) is refused, as its slot held nothing.
 */
export function overfillsSlots(
  library: ComponentLibrary,
  before: readonly NodeDoc[],
  after: readonly NodeDoc[],
): boolean {
  const held = slotCounts(library, before);
  for (const [slot, count] of slotCounts(library, after)) {
    if (count > (held.get(slot) ?? 0)) return true;
  }
  return false;
}

const EmptySlot: SlotComponent = () => null;

/** The slot component for `name`, or one that renders nothing. */
export function slotComponent(props: ComponentRenderProps, name: string): SlotComponent {
  return props.slots[name] ?? EmptySlot;
}

/** Attribute names React expects in camel case; the others pass as they are. */
const REACT_ATTRIBUTE_NAMES: Readonly<Record<string, string>> = { tabindex: "tabIndex" };

/**
 * A component's output with the node's Advanced-mode options (F-ED-11) on its root element: the
 * extra classes after its own, the attributes, and the anchor as its `id`. The options are checked
 * again here, so nothing outside the allow-list reaches a page whatever the document holds. An
 * attribute the component wrote itself stays its own (#650): its scripts read some of them, such as
 * a Carousel's `data-interval`. Output whose root isn't an HTML element is left as it is.
 */
export function withAdvanced(output: ReactNode, advanced: unknown): ReactNode {
  if (advanced === undefined || !hasElementRoot(output)) {
    return output;
  }
  // As a file has them: an attribute only the export writes is left out (#650).
  const parsed = storedAdvancedSchema.safeParse(advanced);
  if (!parsed.success) {
    return output;
  }
  const { className, attributes = {}, anchorId } = parsed.data;
  const props = output.props as Readonly<Record<string, unknown>>;
  const own = props.className;
  return cloneElement(output, {
    ...Object.fromEntries(
      Object.entries(attributes)
        .map(([name, value]) => [REACT_ATTRIBUTE_NAMES[name] ?? name, value] as const)
        .filter(([name]) => props[name] === undefined),
    ),
    ...(anchorId === undefined || anchorId === "" ? {} : { id: anchorId }),
    ...(className === undefined || className === ""
      ? {}
      : { className: typeof own === "string" && own !== "" ? `${own} ${className}` : className }),
  } as Record<string, unknown>);
}
