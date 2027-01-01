import {
  imageValueSchema,
  isResponsiveValue,
  LOOK_FIELDS,
  type Responsive,
  resolveResponsive,
} from "@webforge/model";
import { matchesWhen, type When } from "./component-facts.js";
import { drawsPictureBehind, type PictureBehind } from "./picture-behind.js";

/** `value`, set once or per device (F-ED-4), as each device has it: one value where it's the same. */
export const onEachDevice = (value: unknown): readonly unknown[] =>
  isResponsiveValue(value as Responsive<unknown>)
    ? (["desktop", "tablet", "mobile"] as const).map((device) =>
        resolveResponsive(value as Responsive<unknown>, device),
      )
    : [value];

/**
 * Whether `on` holds for `value` on any device: the value itself, or one of its per-device values
 * (F-ED-4).
 */
export const onAnyDevice = (value: unknown, on: (one: unknown) => boolean): boolean =>
  onEachDevice(value).some(on);

/**
 * A field shown only while a number field is at least `atLeast` (6.16c): the element's own, or with
 * `of: "parent"` the element holding it. A Table's headings past its Columns, and its rows' cells.
 * The number is the field's value read as one (a select's `"3"`).
 */
export type ShownAtLeast = {
  readonly field: string;
  readonly atLeast: number;
  readonly of?: "parent" | undefined;
};

/**
 * When a field is hidden by the values of others (#1635): `when` they match, or `unless` they do,
 * the element's own or, with `of: "parent"`, those of the element holding it. A Feature's image,
 * drawn in one layout of its section: `{ unless: { variant: "rows" }, of: "parent" }`.
 */
export type HidesWhen = (
  | { readonly when: When; readonly unless?: undefined }
  | { readonly unless: When; readonly when?: undefined }
) & { readonly of?: "parent" | undefined };

/**
 * Whether a declaration's `when` or `unless` holds for an element with `values`, or for what holds it
 * with `of: "parent"`: its own `defaults` count for a value not set. Undefined without the parent it
 * asks about, as nobody can tell. The one reader of {@link HidesWhen} and `SaidBy`.
 */
export function holdsWhen(
  {
    when,
    unless,
    of,
  }: Omit<HidesWhen, "when" | "unless"> & {
    readonly when?: When | undefined;
    readonly unless?: When | undefined;
  },
  values: Readonly<Record<string, unknown>>,
  defaults: Readonly<Record<string, unknown>> | undefined,
  parent: HidingParent | undefined,
): boolean | undefined {
  const from = of === "parent" ? parent?.values : values;
  if (from === undefined) return undefined;
  // A parent's values come with its defaults; an element's own may not (`HidingParent`).
  const matches = matchesWhen(when ?? unless, from, of === "parent" ? {} : defaults);
  return matches === (unless === undefined);
}

/**
 * The type of a column of the Footer (HF-4, 5.39), where a section draws its column form: see
 * `columnHides`.
 */
export const FOOTER_COLUMN = "FooterColumn";

/**
 * The element holding another, as {@link hiddenFieldsOf} reads it: its type, and its values with
 * its defaults in them, which every caller puts there.
 */
export type HidingParent = {
  readonly type: string;
  readonly values: Readonly<Record<string, unknown>>;
};

/** What {@link hiddenFieldsOf} reads of a component: its layouts' hidden fields, and its fields. */
export type Hiding = {
  readonly variantHides?: Readonly<Record<string, readonly string[]>> | undefined;
  readonly columnHides?: readonly string[] | undefined;
  readonly shownAtLeast?: Readonly<Record<string, ShownAtLeast>> | undefined;
  readonly hidesWhen?: Readonly<Record<string, HidesWhen>> | undefined;
  readonly fields?: Readonly<Record<string, unknown>> | undefined;
  readonly pictureBehind?: readonly PictureBehind[] | undefined;
  readonly subtitleField?: string | undefined;
  readonly defaults?: Readonly<Record<string, unknown>> | undefined;
};

/**
 * The fields {@link hiddenFieldsOf} hides by other values, whatever the layout: the Appearance
 * group's Border colour (2.22b), a section's overlay (2.26), a gradient's colours (CT-10) and its
 * opacity over a picture (CT-14).
 */
const HIDDEN_BY_VALUES = [
  "lookBorderColor",
  "overlay",
  "overlayColor",
  "lookGradientFrom",
  "lookGradientTo",
  "lookGradientOpacity",
] as const;

/** The settings of a section's subtitle, the line under its title (3.13b): *Subtitle size* and on. */
const SUBTITLE_SETTINGS = LOOK_FIELDS.filter((name) => name.startsWith("lookSubtitle"));

/**
 * Whether `component`, with the settings of a subtitle every titled section has, draws none while
 * the fields in `hidden` are hidden (#2947): it has no `subtitleField`, or that field is hidden.
 */
const withoutSubtitle = ({ subtitleField }: Hiding, hidden: ReadonlySet<string>): boolean =>
  subtitleField === undefined || hidden.has(subtitleField);

/**
 * Whether `field`, called `name`, is the switch for a section's text under its title (#2966): a
 * toggle, so a site's own component with a choice it calls `showText` keeps its text.
 */
export const isTextSwitch = (name: string, field: unknown): boolean =>
  name === "showText" &&
  typeof field === "object" &&
  field !== null &&
  "kind" in field &&
  field.kind === "toggle";

/** Whether `fields` have the switch for a section's text under its title: {@link isTextSwitch}. */
const hasTextSwitch = (fields: NonNullable<Hiding["fields"]>): boolean =>
  isTextSwitch("showText", fields.showText);

/**
 * The fields of `component` that {@link hiddenFieldsOf} can hide, with some values or other: its
 * layouts' and {@link HIDDEN_BY_VALUES} it has, and its subtitle's settings. A field not among them
 * is never hidden, so a reader can leave the work of hiding out for it (#670).
 */
export function hideableFieldsOf(component: Hiding): Set<string> {
  const names = new Set([
    ...Object.values(component.variantHides ?? {}).flat(),
    ...Object.keys(component.shownAtLeast ?? {}),
    ...Object.keys(component.hidesWhen ?? {}),
    ...(component.columnHides ?? []),
  ]);
  const fields = component.fields ?? {};
  for (const name of HIDDEN_BY_VALUES) {
    if (Object.hasOwn(fields, name)) names.add(name);
  }
  if (hasTextSwitch(fields)) names.add("text");
  if (withoutSubtitle(component, names)) {
    for (const name of SUBTITLE_SETTINGS) if (Object.hasOwn(fields, name)) names.add(name);
  }
  return names;
}

/**
 * The fields `component`'s chosen layout doesn't use (#311), or that its values leave unused, from
 * its `values` (with its defaults), or its `parent` (its type, and its values with their defaults)
 * leaves unused: the Edit panel hides them, the export leaves their pictures, files and behaviours
 * out, and Site Check doesn't read them (#670). React-free, so Site Check and the catalogue as data
 * read it as the library does. Without `parent`, a field shown by its parent's values shows, and
 * a section's frame fields show, as out of a Footer column.
 */
export function hiddenFieldsOf(
  component: Hiding,
  values: Readonly<Record<string, unknown>>,
  parent?: HidingParent,
): Set<string> {
  const variant = values.variant;
  const hidden = new Set(
    typeof variant === "string" ? (component.variantHides?.[variant] ?? []) : [],
  );
  // In a Footer column, a section draws its column form, which leaves its frame out (#1334).
  if (parent?.type === FOOTER_COLUMN) {
    for (const name of component.columnHides ?? []) hidden.add(name);
  }
  // A field shown only from some number on (6.16c): a Table's sixth heading, with six Columns.
  for (const [name, { field, atLeast, of }] of Object.entries(component.shownAtLeast ?? {})) {
    const from = of === "parent" ? parent?.values : values;
    if (from === undefined) continue;
    const number = Number(from[field]);
    if (!(number >= atLeast)) hidden.add(name);
  }
  // A field shown only with some values of others (#1635), or hidden with them.
  for (const [name, hides] of Object.entries(component.hidesWhen ?? {})) {
    if (holdsWhen(hides, values, component.defaults, parent) === true) hidden.add(name);
  }
  const fields = component.fields ?? {};
  // A section's text under its title, only while its switch is on (#2966, `OPTIONAL_TEXT_FIELDS`).
  if (hasTextSwitch(fields) && values.showText !== true) hidden.add("text");
  // The Appearance group's Border colour, only while it draws a border on some device (2.22b).
  if (
    Object.hasOwn(fields, "lookBorderColor") &&
    !onAnyDevice(values.lookBorder, (one) => one === "thin" || one === "thick")
  ) {
    hidden.add("lookBorderColor");
  }
  // A gradient's colours, only while it has a direction on some device (CT-10): *None* keeps them
  // for when one is chosen again.
  const gradient = onAnyDevice(
    values.lookGradientDirection,
    (one) => typeof one === "string" && one !== "default",
  );
  if (Object.hasOwn(fields, "lookGradientFrom") && !gradient) {
    hidden.add("lookGradientFrom");
    hidden.add("lookGradientTo");
  }
  // Its opacity, only over a picture behind the content, where it sets how much shows (CT-14).
  if (
    Object.hasOwn(fields, "lookGradientOpacity") &&
    !(gradient && drawsPictureBehind(component, values))
  ) {
    hidden.add("lookGradientOpacity");
  }
  // A section's overlay, only once it has a picture to lie over (2.26): its background image, or
  // the one a section draws itself (the Hero's, behind its text, HH-3).
  const under = Object.hasOwn(fields, "backgroundImage")
    ? imageValueSchema.safeParse(values.backgroundImage).success
    : drawsPictureBehind(component, values);
  if (Object.hasOwn(fields, "overlay") && !under) {
    hidden.add("overlay");
    hidden.add("overlayColor");
  }
  // The settings of a section's subtitle, only while it draws one (#2947). Last, as its text can be
  // hidden by any rule above.
  if (withoutSubtitle(component, hidden)) {
    for (const name of SUBTITLE_SETTINGS) if (Object.hasOwn(fields, name)) hidden.add(name);
  }
  return hidden;
}
