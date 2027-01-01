import { t } from "@webforge/i18n/components";
import {
  choicesOf,
  imageValueSchema,
  isResponsiveValue,
  linkValueSchema,
  RESERVED_ITEM_FIELDS,
  type Responsive,
  responsiveBoxOf,
  type TextStyle,
} from "@webforge/model";
import { cloneElement, createElement, Fragment, isValidElement, type ReactNode } from "react";
import {
  APPEARANCE_FIELDS,
  appearanceBoxClasses,
  appearanceTextClasses,
  DIALOG_ELEMENT_FIELDS,
  DIALOG_FIELDS,
} from "./appearance.js";
import { hasHoverColour, hasOwnBackground } from "./background-values.js";
import { BEHAVIOUR_SCRIPTS } from "./behaviours.js";
import { textValue } from "./bindings.js";
import { ElementBoxText, textAround } from "./box-text.js";
import type { ComponentDef, ComponentLibrary, ComponentRenderProps } from "./component-def.js";
import type { BusinessFact, When } from "./component-facts.js";
import { TOKEN_KINDS } from "./field-values.js";
import { iconNameOf, isIconName } from "./icons.js";
import type { OwnSurface } from "./own-surface.js";
import { withPlacedSlots } from "./placed-slots.js";
import type { SaidBy } from "./said-by.js";
import type { BehaviourName, DefaultsOf, FieldDef, RenderPropsOf, ValuesOf } from "./schema.js";
import { slotComponent } from "./slots.js";
import { followsGround, forOwnText } from "./text-around.js";
import { textOnBackgroundClasses } from "./text-on-background.js";
import { PageHeadingHere, SectionTitleAppearance } from "./typography.js";

/** The longest name an option group may have (UX-13), in characters. */
const MAX_OPTION_GROUP = 40;

/** An option group's id: lower camel case, at most 40 characters ("typography", "textStyle"). */
const OPTION_GROUP_ID = /^[a-z][a-zA-Z0-9]{0,39}$/;

/** The field a component's layout variants are stored in. */
const VARIANT_FIELD = "variant";

/** The fields of a component: its definition's, by field name. */
type Fields = Readonly<Record<string, FieldDef>>;

/**
 * What {@link defineComponent} takes: a {@link ComponentDef} whose `defaults`, `render` and
 * `textStyle` are typed by its `fields` (R7), and optionally its layout variants (a Hero with the
 * image on the left or right, a grid of two or three columns), which become a Style choice named
 * `variant`, defaulting to the first. The component renders each one. A variant that leaves some
 * fields out (a text-only Hero has no image) names them in `hides`, and the Edit panel hides them
 * while that layout is chosen (#311).
 */
export type ComponentSpec<F extends Fields, Variant extends string = never> = Omit<
  ComponentDef,
  | "fields"
  | "icon"
  | "defaults"
  | "render"
  | "textStyle"
  | "behaviours"
  | "mainHeading"
  | "collects"
  | "ownSurface"
  | "ownCode"
  | "sells"
  | "ratings"
  | "prices"
  | "saidBy"
  | "expires"
  | "showsBusiness"
  | "foldedField"
> & {
  /**
   * The Lucide icon it is known by in the Add panel and Layers, by its current name ("megaphone").
   * No other kind has the same (#1753): `pnpm icons-check` checks it.
   */
  readonly icon: string;
  readonly fields: F;
  /**
   * How it writes the page's main heading, `<h1>` (#982), by its own fields: from the text in
   * `field` while those in `when` have those values, or each `<h1>` in `field`'s HTML (`html`).
   */
  readonly mainHeading?: {
    readonly field: keyof F & string;
    readonly when?: { readonly [name in keyof F & string]?: string };
    readonly html?: true;
  };
  /**
   * What it collects from a visitor (#1643), by its own fields: a message through the form
   * service, or a sign-up posted to the address in `addressField`; with `when`, only while those
   * fields have those values.
   */
  readonly collects?:
    | {
        readonly what: "message";
        readonly when?: { readonly [name in keyof F & string]?: string | boolean };
      }
    | {
        readonly what: "signup";
        readonly addressField: keyof F & string;
        readonly when?: { readonly [name in keyof F & string]?: string | boolean };
      };
  /**
   * The surfaces it draws itself on (#1641), the first that matches its fields (`when`) and, a
   * child's, its parent's (`whenParent`): see `OwnSurface`.
   */
  readonly ownSurface?: readonly {
    readonly draws: OwnSurface["draws"];
    readonly when?: { readonly [name in (keyof F & string) | "variant"]?: string | boolean };
    readonly whenParent?: When;
  }[];
  /** The field holding its own HTML, CSS and script (#1995): Site Check reads it, and the export. */
  readonly ownCode?: { readonly field: keyof F & string };
  /** The field holding its payment link: it sells something (#1995), which Site Check checks. */
  readonly sells?: { readonly linkField: keyof F & string };
  /** Its fields holding a rating (#1532, #1599): marked as an example when a generated change writes one. */
  readonly ratings?: readonly (keyof F & string)[];
  /** Its text fields that are a price by what they're for (#3068, #3069). */
  readonly prices?: readonly (keyof F & string)[];
  /** Its text fields that say what somebody said, and who (#1533): see `SaidBy`. */
  readonly saidBy?: SaidBy & { readonly fields: readonly (keyof F & string)[] };
  /** The date field (`YYYY-MM-DD`) after which it's out of date (#1995), which Site Check tips on. */
  readonly expires?: { readonly lastDayField: keyof F & string };
  /** Its rich text field that's hidden while it's closed (#3043), which the Edit panel shows too. */
  readonly foldedField?: keyof F & string;
  /** Which of Site Settings' business facts it shows (#1995): see `businessShownBy`. */
  readonly showsBusiness?: readonly {
    readonly fact: BusinessFact;
    readonly off?: keyof F & string;
    readonly ownField?: keyof F & string;
  }[];
  readonly defaults: DefaultsOf<F>;
  readonly variants?: readonly {
    readonly label: string;
    readonly value: Variant;
    /** The fields this layout doesn't use: hidden in the Edit panel, their values kept. */
    readonly hides?: readonly (keyof F & string)[];
  }[];
  /** A sentence under the Layout choice, for what a layout's name can't say (#2093). */
  readonly variantsHelp?: string;
  readonly render: (props: RenderPropsOf<F, Variant>) => ReactNode;
  /**
   * The theme's text style its text is set in (h1–h6, body, small), from its values; none for a
   * component without text of its own. Sets how much contrast a colour on it needs (WCAG AA's
   * large text, 1.37).
   */
  readonly textStyle?: (values: ValuesOf<F, Variant>) => TextStyle | undefined;
  /**
   * The `webforge.js` behaviours it needs on the exported site: always, or as its values ask
   * (`(values) => values.sticky ? ["menu", "sticky"] : ["menu"]`).
   */
  readonly behaviours?:
    | readonly BehaviourName[]
    | ((values: ValuesOf<F, Variant>) => readonly BehaviourName[]);
  /**
   * An element whose Appearance styles a part of it, marked {@link LOOK_TARGET}, rather than its
   * root (2.22b): the Button's button, not the row that aligns it. Only these are searched.
   */
  readonly lookTarget?: boolean;
  /**
   * An element whose text has a colour of its own, whatever the text around it has: a Button's
   * label. A Text colour chosen round it doesn't reach its text, so its Background still sets it.
   */
  readonly ownText?: true;
};

/** `value`, or with `one` applied to each device's value if it is set per device (F-ED-4). */
function eachDevice(value: unknown, one: (value: unknown) => unknown): unknown {
  if (!isResponsiveValue(value as Responsive<unknown>)) return one(value);
  const { $responsive } = value as { readonly $responsive: Readonly<Record<string, unknown>> };
  return {
    $responsive: Object.fromEntries(
      Object.entries($responsive).map(([device, each]) => [device, one(each)]),
    ),
  };
}

/** The Desktop value of a value that may be set per device. */
function desktopOf(value: unknown): unknown {
  return isResponsiveValue(value as Responsive<unknown>)
    ? (value as { readonly $responsive: { readonly desktop?: unknown } }).$responsive.desktop
    : value;
}

/**
 * A function that gives a field's stored value as `render` gets it (`FieldValue`). The document
 * comes from a file, so it can hold anything: a choice not offered falls back to the default (or
 * the field's `unset`), else the first choice; an invalid image or link is left out; text is something to render.
 */
function valueReader(field: FieldDef, initial: unknown): (value: unknown) => unknown {
  const choices = choicesOf(field);
  // A field without a default reads as it draws while unset (`unset`): Gradient opacity's 50%.
  const fallback = desktopOf(initial ?? field.unset);
  const one = (value: unknown): unknown => {
    switch (field.kind) {
      case "text":
        if (field.inline === true) return textValue(value);
        return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
      case "richtext":
        return textValue(value);
      case "select":
      case "spacing":
      case "slider": {
        const offered = choices ?? [];
        if (typeof value === "string" && offered.includes(value)) return value;
        return typeof fallback === "string" && offered.includes(fallback) ? fallback : offered[0];
      }
      case "color":
        // Any colour ref, not only the choices offered first (1.37, ADR 0009).
        return typeof value === "string"
          ? value
          : typeof fallback === "string"
            ? fallback
            : "default";
      case "toggle":
        return typeof value === "boolean" ? value : fallback === true;
      case "media": {
        const image = imageValueSchema.safeParse(value);
        return image.success ? image.data : undefined;
      }
      // A name Lucide doesn't have (a file from elsewhere) draws no icon.
      case "icon":
        return isIconName(value) ? value : isIconName(fallback) ? fallback : undefined;
      case "code":
        return typeof value === "string" ? value : typeof fallback === "string" ? fallback : "";
      case "pages": {
        // Page ids; anything else, as an old or hand-edited file may hold, is left out.
        const ids = Array.isArray(value) ? value : Array.isArray(fallback) ? fallback : [];
        return ids.filter((id): id is string => typeof id === "string");
      }
      case "link": {
        const link = linkValueSchema.safeParse(value);
        if (link.success) return link.data;
        return typeof value === "string" ? value : undefined;
      }
      case "list":
        return Array.isArray(value) ? value : Array.isArray(initial) ? initial : [];
      default:
        return value;
    }
  };
  // A box reads its older forms too, per device or not (1.32).
  if (field.kind === "box") return (value) => responsiveBoxOf(value);
  return field.responsive === true ? (value) => eachDevice(value, one) : one;
}

/** Whether `type` only passes its one child through: a fragment, or a context's provider. */
function passesThrough(type: unknown): boolean {
  if (type === Fragment) return true;
  const kind = (type as { readonly $$typeof?: unknown } | null)?.$$typeof;
  return kind === Symbol.for("react.context") || kind === Symbol.for("react.provider");
}

/**
 * The attribute an element puts on the part of it its Appearance belongs on, when that isn't its
 * root: a Button's link, inside the row that aligns it; an Icon's drawing (2.22b). Never drawn: the
 * Appearance takes it off.
 */
export const LOOK_TARGET = "data-wf-look";

/**
 * `node` with `classes` on its element marked {@link LOOK_TARGET}, the mark gone; and if found. It
 * looks at the node itself, then into its children at any depth, a list mapped from data included.
 */
function onTarget(node: ReactNode, classes: string): readonly [ReactNode, boolean] {
  if (Array.isArray(node)) {
    let found = false;
    const placed = node.map((child: ReactNode) => {
      if (found) return child;
      const [next, here] = onTarget(child, classes);
      found = here;
      return next;
    });
    return found ? [placed, true] : [node, false];
  }
  if (!isValidElement(node)) return [node, false];
  const props = node.props as {
    readonly className?: unknown;
    readonly children?: ReactNode;
    readonly [LOOK_TARGET]?: unknown;
  };
  if (Object.hasOwn(props, LOOK_TARGET)) {
    return [
      cloneElement(node, {
        [LOOK_TARGET]: undefined,
        ...(classes === "" ? {} : { className: joined(props.className, classes) }),
      } as Record<string, unknown>),
      true,
    ];
  }
  const { children } = props;
  if (children === undefined) return [node, false];
  const [placed, found] = onTarget(children, classes);
  if (!found) return [node, false];
  // Spread, so several children stay a list React keys by position, as they were.
  return [
    cloneElement(node, {}, ...(Array.isArray(children) ? (placed as ReactNode[]) : [placed])),
    true,
  ];
}

/** `own` classes, if a string, with `classes` after them. */
const joined = (own: unknown, classes: string) =>
  typeof own === "string" && own !== "" ? `${own} ${classes}` : classes;

/**
 * An element's output with its Appearance (2.22): the Text and the other controls' classes after
 * its own, on its root element (through a fragment or a context's provider around it), or, for a
 * component with `lookTarget`, on the part it marks {@link LOOK_TARGET}, wherever that is. What it
 * holds is drawn without its section's title styling, so a section's Appearance reaches no title
 * but its own, and none of its titles is the page's main heading (#1173); and the boxes it holds
 * keep a Text colour chosen for it (#2965). Output with no HTML element at its root is left as it
 * is (a test checks every element's root is one).
 */
function withAppearance(
  output: ReactNode,
  values: Readonly<Record<string, unknown>>,
  classes: string,
  lookTarget: boolean,
): ReactNode {
  if (!isValidElement(output)) return output;
  if (typeof output.type !== "string") {
    const { children } = output.props as { readonly children?: ReactNode };
    return passesThrough(output.type) && isValidElement(children)
      ? cloneElement(output, {}, withAppearance(children, values, classes, lookTarget))
      : output;
  }
  // Only the components that mark a part are searched for one (Button, Icon).
  const [marked, found] = lookTarget ? onTarget(output, classes) : [output, false];
  const root = isValidElement(marked) ? marked : output;
  const { className, children } = root.props as {
    readonly className?: unknown;
    readonly children?: ReactNode;
  };
  const changed = (
    classes === "" || found ? {} : { className: joined(className, classes) }
  ) as Record<string, unknown>;
  // An element with nothing inside (an `<hr>`, HTML set as it is) has no title to keep it from.
  return children === undefined
    ? cloneElement(root, changed)
    : cloneElement(
        root,
        changed,
        // Spread, so several children stay a list React keys by position, as they were. Nor is a
        // title it holds the page's main heading (#1173).
        createElement(
          SectionTitleAppearance.Provider,
          { value: "" },
          createElement(
            PageHeadingHere.Provider,
            { value: false },
            createElement(
              ElementBoxText,
              { values },
              ...(Array.isArray(children) ? children : [children]),
            ),
          ),
        ),
      );
}

/**
 * A site component (05, S1), checked as it is defined. Its `fields` type its `defaults` and the
 * values its `render` and `textStyle` get (R7): a default for a field it doesn't have, or a choice
 * it doesn't offer, is a type error, and `render` gets each value in its field's form, read from
 * whatever the document holds (see `FieldValue`). Checked as the module loads, so a mistake fails
 * every test that loads the library instead of reaching a site:
 * - a display name (D2), already translated;
 * - an icon Lucide has, by its current name, for it and each of its presets (#1753);
 * - style fields, and fields that may differ per device (F-ED-4), are design tokens only (C4);
 * - every choice field offers choices, each once, and its default is one of them;
 * - every default is for a field;
 * - an option group's name, if given, is a short name (1 to 40 characters);
 * - the `webforge.js` behaviours it needs exist (see `behaviours/`).
 *
 * `variants` add the layout choice described at {@link ComponentSpec}.
 */
export function defineComponent<const F extends Fields, const Variant extends string = never>(
  spec: ComponentSpec<F, Variant> & { readonly defaults: NoInfer<DefaultsOf<F>> },
): ComponentDef {
  return build(spec, false);
}

/**
 * {@link defineComponent} for a section that {@link defineSection} has framed: it adds the
 * section's colours, padding and margin and draws its `<section>`. For `frame.tsx` only.
 */
export function defineFramedSection<const F extends Fields, const Variant extends string = never>(
  spec: ComponentSpec<F, Variant> & { readonly defaults: NoInfer<DefaultsOf<F>> },
): ComponentDef {
  return build(spec, true);
}

function build<const F extends Fields, const Variant extends string = never>(
  spec: ComponentSpec<F, Variant>,
  framed: boolean,
): ComponentDef {
  const {
    variants,
    variantsHelp,
    render,
    textStyle,
    behaviours,
    lookTarget = false,
    ownText = false,
    ...def
  } = spec;
  const name = def.label.trim() === "" ? "A component" : `'${def.label}'`;
  function fail(problem: string): never {
    throw new Error(`${name} ${problem}`);
  }
  if (def.label.trim() === "") fail("needs a display name");
  for (const icon of [def.icon, ...(def.presets ?? []).map((preset) => preset.icon)]) {
    const current = iconNameOf(icon);
    if (current === undefined) fail(`has the icon "${icon}", which Lucide doesn't have`);
    if (current !== icon) fail(`has the icon "${icon}", which Lucide now calls "${current}"`);
  }
  // Every section is drawn in the same frame, with the same colours, padding and margin (2.19).
  if (def.place === "section" && !framed) {
    fail("is a section: define it with defineSection, which adds its frame, padding and margin");
  }
  // Every element has the Appearance group (2.22), first so the Style tab shows it before its own
  // options, and Style this ‹component›…'s deeper groups (3.13b), which only the dialog shows; a
  // section's come from its frame. A child is an item of its parent, styled there.
  const appearance = (def.place ?? "element") === "element";
  const styling = { ...APPEARANCE_FIELDS, ...DIALOG_FIELDS, ...DIALOG_ELEMENT_FIELDS };
  if (appearance) {
    for (const own of Object.keys(styling)) {
      if (Object.hasOwn(def.fields, own)) fail(`declares its own "${own}": every element has it`);
    }
  }
  let fields: Fields = appearance ? { ...styling, ...def.fields } : def.fields;
  let defaults: Readonly<Record<string, unknown>> = def.defaults;
  let variantHides: Record<string, readonly string[]> | undefined;
  if (variants !== undefined) {
    if (Object.hasOwn(fields, VARIANT_FIELD))
      fail(`has variants and a field named "${VARIANT_FIELD}"`);
    const [first] = variants;
    if (first === undefined) fail("has no variants");
    for (const { value, hides = [] } of variants) {
      for (const hidden of hides) {
        // Named by the type too; a component built from data could still name one it lacks.
        if (!Object.hasOwn(fields, hidden)) {
          fail(`hides "${hidden}" in its "${value}" layout, which isn't a field`);
        }
      }
      if (hides.length > 0) variantHides = { ...variantHides, [value]: [...new Set(hides)] };
    }
    fields = {
      ...fields,
      [VARIANT_FIELD]: {
        kind: "select",
        group: "style",
        label: t("field.variant"),
        ...(variantsHelp === undefined ? {} : { help: variantsHelp }),
        options: variants.map(({ label, value }) => ({ label, value })),
      },
    };
    defaults = { [VARIANT_FIELD]: first.value, ...defaults };
  }
  for (const { field: pictureField, variants: layouts, inset } of def.pictureBehind ?? []) {
    if (fields[pictureField]?.kind !== "media") {
      fail(`draws "${pictureField}" behind its content, which isn't a picture field`);
    }
    for (const layout of layouts ?? []) {
      if (!(variants ?? []).some((variant) => variant.value === layout)) {
        fail(`draws "${pictureField}" behind its content in "${layout}", which isn't a layout`);
      }
    }
    for (const by of Object.keys(inset ?? {})) {
      if (!Object.hasOwn(fields, by)) {
        fail(`sets "${pictureField}" in from its edges by "${by}", which isn't a field`);
      }
    }
  }
  for (const { draws, when, whenParent } of def.ownSurface ?? []) {
    const drawn = `draws its own surface (${JSON.stringify(draws)})`;
    for (const by of Object.keys(when ?? {})) {
      if (!Object.hasOwn(fields, by)) fail(`${drawn} by "${by}", which isn't a field`);
    }
    if (def.place !== "child" && (draws === "turns" || whenParent !== undefined)) {
      fail(`${drawn} by its parent, but only a child has a parent of one kind`);
    }
  }
  for (const [shown, { field: by, of }] of Object.entries(def.shownAtLeast ?? {})) {
    if (!Object.hasOwn(fields, shown))
      fail(`shows "${shown}" from some number, which isn't a field`);
    // A parent's field is the parent's to have: only a child's own number is checked here.
    if (of === undefined && !Object.hasOwn(fields, by)) {
      fail(`shows "${shown}" by "${by}", which isn't a field`);
    }
    if (of === "parent" && def.place !== "child") {
      fail(`shows "${shown}" by its parent's "${by}", but only a child has a parent of one kind`);
    }
  }
  for (const [name, { when, unless, of }] of Object.entries(def.hidesWhen ?? {})) {
    if (!Object.hasOwn(fields, name)) fail(`hides "${name}" by its values, which isn't a field`);
    const names = Object.keys(when ?? unless ?? {});
    // Every element matches no condition at all, so the field would always be hidden, or never.
    if (names.length === 0) fail(`hides "${name}" by no field's value`);
    for (const by of of === undefined ? names : []) {
      const field = fields[by];
      if (!Object.hasOwn(fields, by) || field === undefined) {
        fail(`hides "${name}" by "${by}", which isn't a field`);
      } else if (field.responsive === true) {
        // A value set for one device is no one value to match, so the field would never be hidden.
        fail(`hides "${name}" by "${by}", which can have a value for each device`);
      }
    }
    if (of === "parent" && def.place !== "child") {
      fail(`hides "${name}" by its parent's values, but only a child has a parent of one kind`);
    }
  }
  for (const [fieldName, field] of Object.entries(fields)) {
    if (field.kind === "list") {
      // An item with one of these would read as an element, or lose its id (ListItem).
      for (const itemField of Object.keys(field.fields)) {
        if (RESERVED_ITEM_FIELDS.has(itemField)) {
          fail(`names a field of "${fieldName}"'s items "${itemField}", which items can't have`);
        }
      }
    }
    const style =
      field.group === "style" || (field.group === undefined && TOKEN_KINDS.has(field.kind));
    if (style && !TOKEN_KINDS.has(field.kind)) {
      fail(`styles with "${fieldName}", a ${field.kind} field: style fields are design tokens`);
    }
    if (field.responsive === true && !TOKEN_KINDS.has(field.kind)) {
      fail(`sets "${fieldName}", a ${field.kind} field, per device: only design tokens can be`);
    }
    if (field.optionGroup !== undefined) {
      const length = field.optionGroup.label.trim().length;
      if (length === 0 || length > MAX_OPTION_GROUP) {
        fail(`puts "${fieldName}" in an option group without a short name`);
      }
      if (!OPTION_GROUP_ID.test(field.optionGroup.id)) {
        fail(`puts "${fieldName}" in an option group without an id such as "typography"`);
      }
    }
    const values = choicesOf(field);
    if (values !== undefined) {
      if (values.length === 0) fail(`offers no choices for "${fieldName}"`);
      if (new Set(values).size !== values.length) fail(`offers a choice twice for "${fieldName}"`);
      // A default set per device (F-ED-4) has a value for each device it sets.
      const value = defaults[fieldName] as Responsive<unknown>;
      const each = isResponsiveValue(value) ? Object.values(value.$responsive) : [value];
      for (const one of each) {
        if (one !== undefined && !values.includes(String(one))) {
          fail(`defaults "${fieldName}" to "${String(one)}", which isn't one of its choices`);
        }
      }
    }
  }
  for (const key of Object.keys(defaults)) {
    if (!Object.hasOwn(fields, key)) fail(`has a default for "${key}", which isn't a field`);
  }
  // Those named by a function are checked by their type (`BehaviourName`).
  for (const behaviour of typeof behaviours === "function" ? [] : (behaviours ?? [])) {
    if (!Object.hasOwn(BEHAVIOUR_SCRIPTS, behaviour)) {
      fail(`needs the behaviour "${behaviour}", which isn't in behaviours/`);
    }
  }

  const readers = Object.entries(fields)
    .filter(([, field]) => field.kind !== "slot")
    .map(([fieldName, field]) => [fieldName, valueReader(field, defaults[fieldName])] as const);
  const slotNames = Object.entries(fields)
    .filter(([, field]) => field.kind === "slot")
    .map(([fieldName]) => fieldName);
  /** The values `render` gets: every field's as its kind gives it, the rest (`bindings`) as stored. */
  const valuesOf = (stored: Readonly<Record<string, unknown>>) => {
    const values: Record<string, unknown> = { ...stored };
    for (const [fieldName, read] of readers) values[fieldName] = read(stored[fieldName]);
    return values as ValuesOf<F, Variant>;
  };
  return {
    ...def,
    ...(framed ? { framed: true } : {}),
    fields,
    defaults,
    ...(variantHides === undefined ? {} : { variantHides }),
    render: (props: ComponentRenderProps) => {
      const values = valuesOf(props.values);
      const output = render({
        id: props.id,
        values,
        slots: Object.fromEntries(
          slotNames.map((slot) => [slot, slotComponent(props, slot)]),
        ) as RenderPropsOf<F, Variant>["slots"],
        context: props.context,
      });
      if (!appearance) return output;
      const classes = [
        appearanceTextClasses(values),
        appearanceBoxClasses(values),
        !followsGround(def, values) && (hasOwnBackground(values) || hasHoverColour(values))
          ? textOnBackgroundClasses(
              values,
              ownText ? forOwnText(textAround()) : textAround(),
              !ownText && def.graphic !== true,
            )
          : "",
      ]
        .filter((part) => part !== "")
        .join(" ");
      return withAppearance(output, values, classes, lookTarget);
    },
    ...(textStyle === undefined ? {} : { textStyle: (stored) => textStyle(valuesOf(stored)) }),
    ...(behaviours === undefined
      ? {}
      : {
          behaviours:
            typeof behaviours === "function"
              ? (stored: Readonly<Record<string, unknown>>) => behaviours(valuesOf(stored))
              : behaviours,
        }),
  };
}

/**
 * The library of `families` (each module's components, by type): one record, a type defined once.
 * A slot that `accepts` a place holds every component of that place (ADR 0005): a Section takes
 * each element, including those of families added later, without listing them.
 */
export function createLibrary(
  ...families: readonly Readonly<Record<string, ComponentDef>>[]
): ComponentLibrary {
  const components: Record<string, ComponentDef> = {};
  for (const family of families) {
    for (const [type, def] of Object.entries(family)) {
      if (Object.hasOwn(components, type))
        throw new Error(`The component "${type}" is defined twice`);
      components[type] = def;
    }
  }
  return { components: withPlacedSlots(components) };
}

/**
 * `library` with `added` too (#2158): a new list, each slot that accepts a place taking the added
 * components of that place as well. A site's own components (ADR 0028) are added this way.
 */
export function withComponents(
  library: ComponentLibrary,
  added: Readonly<Record<string, ComponentDef>>,
): ComponentLibrary {
  return createLibrary(library.components, added);
}
