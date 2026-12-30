import { z } from "zod";
import { problemParams } from "./component-problems.js";
import { documentIssue, RESERVED_NODE_PROPS } from "./documents.js";
import {
  choicesOf,
  type FieldData,
  fieldDataSchema,
  fieldNameSchema,
  type ListItemFieldData,
} from "./field-data.js";
import { type ComponentId, componentIdSchema } from "./ids.js";
import { isRecord } from "./is-record.js";
import {
  type ItemFieldsShape,
  itemFieldsOfKind,
  listItemValues,
  mapListItemValues,
  PICTURES,
} from "./list-items.js";
import { oneLine } from "./one-line.js";
import { responsiveSchema } from "./responsive.js";

/**
 * A site's own components (ADR 0028, C1): sections and elements the person made, or had an AI app
 * make, kept in the site's file as their source and a descriptor of their fields. The source is
 * the site's content, from outside: nothing here draws or runs it, and whether it may run is
 * decided on this computer, never by the file (ADR 0028 point 2).
 */

/**
 * The longest source a component can have, in characters: a component of a few hundred lines is
 * a few thousand. The file is outside input, so its part is bounded; its compiled code has a
 * bound of its own, {@link COMPILED_COMPONENT_MAX}.
 */
export const COMPONENT_SOURCE_MAX = 100_000;

/**
 * The longest a component's compiled code can be, in characters (C2): an ordinary one grows
 * about 1.6 times, and one that's all empty elements 9.8 times. One that repeats a short name for
 * a long import can grow without end, which this stops.
 */
export const COMPILED_COMPONENT_MAX = 10 * COMPONENT_SOURCE_MAX;

/**
 * The version of the components' contract (`@webforge/component`) a component made now is written
 * for. Any change to what the contract offers makes a new one, additions included: the number is
 * all a file says, so it's how an older Webforge knows it can't draw a component (ADR 0028's
 * amendment of 24 Dec 2026). Version 1 is closed: C7 (#2165) let people add components.
 */
export const COMPONENT_CONTRACT = 1;

/** The most refusals one compile of a component reports. */
export const COMPONENT_REFUSALS_MAX = 20;

/** The longest module name a component's refusal gives, in characters. */
export const REFUSED_MODULE_NAME_MAX = 200;

/** The longest name a component can have, as the Add panel and Layers show it ("Price card"). */
export const COMPONENT_LABEL_MAX = 100;

/** A character that can be seen: no space or filler, nor one drawn as nothing. */
const SEEN = /[^\p{Default_Ignorable_Code_Point}\p{Z}\s\u2800]/u;

/**
 * The name a component's descriptor gives, cleaned: whoever made it wrote it, so nothing in it may
 * break a line, or hide or turn the words round it. Empty when nothing in it can be seen: what's
 * shown then is `shownComponentName`'s, in site-components.
 */
export const componentName = ({ label }: { readonly label: string }): string => {
  const name = oneLine(label, COMPONENT_LABEL_MAX);
  return SEEN.test(name) ? name : "";
};

/** The longest Add panel group a component can name. */
export const COMPONENT_CATEGORY_MAX = 100;

/** The most fields a component can have. */
export const COMPONENT_FIELDS_MAX = 100;

/**
 * The longest a descriptor's fields and defaults can be together, as JSON: every string in them
 * is bounded by it, as a field's schema bounds none of its own.
 */
export const COMPONENT_DESCRIPTOR_MAX = 100_000;

/**
 * The kinds of field a component's descriptor leaves out: `slot` (nothing is dropped inside one
 * yet), `code` (an AI app is kept from code fields, S19), and `box` and `pages`, which only
 * Webforge's own dialogs and menu set.
 */
const LEFT_OUT_KINDS: ReadonlySet<FieldData["kind"]> = new Set(["slot", "code", "box", "pages"]);

/** What starts a site's own component's type: no built-in type has a colon. */
const STORED_TYPE_PREFIX = "custom:";

/**
 * The type a site's own component is placed by, `custom:<id>`: kept apart from Webforge's own types
 * (PascalCase, no colon), and from another site's component of the same name.
 */
export const storedComponentType = (id: ComponentId): string => `${STORED_TYPE_PREFIX}${id}`;

/** Whether `type` is a site's own component's, by its form alone. */
export const isStoredComponentType = (type: string): boolean => type.startsWith(STORED_TYPE_PREFIX);

/** A name for people: some text, not only spaces, kept as written. */
const nameSchema = (max: number) =>
  z
    .string()
    .max(max)
    .refine((name) => name.trim() !== "", { message: "A name has some text" });

/**
 * The names a site's own component's field can't take, besides the Appearance group's (`look…`): an
 * element's own (`id`, `note` and the rest of RESERVED_NODE_PROPS); those Webforge gives every
 * section or element, a section's frame, background and entrance, and a layout's `variant`; and those
 * React and Puck read on a component's props. A test in site-components checks the frame's names are
 * these.
 */
export const RESERVED_COMPONENT_FIELDS: ReadonlySet<string> = new Set([
  ...RESERVED_NODE_PROPS,
  "contentWidth",
  "colors",
  "padding",
  "margin",
  "entrance",
  "entranceDelay",
  "backgroundImage",
  "overlay",
  "overlayColor",
  "variant",
  "key",
  "ref",
  "children",
  "puck",
  "editMode",
]);

/** What starts the name of each of the Appearance group's fields: `lookColor`, `lookPadding`. */
const LOOK_PREFIX = /^look[A-Z0-9]/;

/** Whether `name` is one a site's own component's field can take. */
export const isOwnFieldName = (name: string): boolean =>
  !RESERVED_COMPONENT_FIELDS.has(name) && !LOOK_PREFIX.test(name);

/**
 * What a choice field's default may be: one of its `choices`, or, for a field set per device
 * (`responsive`, F-ED-4), one for each device as `responsiveSchema` reads them.
 */
const choiceSchema = (choices: readonly string[], perDevice: boolean): z.ZodType => {
  const one = z.string().refine((value) => choices.includes(value));
  return perDevice ? responsiveSchema(one) : one;
};

/**
 * Checks the choice fields of `fields`, with their `defaults`, at `path`: each has a choice, none
 * repeated, and its default, when it has one, is one of them. A list's `items` are never set per
 * device, whatever their fields say, as a value a field may hold is read (`fieldValueSchema`).
 */
function checkChoices(
  fields: Readonly<Record<string, FieldData | ListItemFieldData>>,
  defaults: Readonly<Record<string, unknown>>,
  path: readonly (string | number)[],
  ctx: z.RefinementCtx,
  items: boolean,
): void {
  for (const [name, field] of Object.entries(fields)) {
    const choices = choicesOf(field);
    if (choices === undefined) continue;
    if (choices.length === 0 || new Set(choices).size !== choices.length) {
      ctx.addIssue({
        code: "custom",
        message: "A field of choices has some, each once",
        ...problemParams("choices"),
        path: [...path, "fields", name],
      });
    }
    const perDevice = !items && field.responsive === true;
    if (
      Object.hasOwn(defaults, name) &&
      !choiceSchema(choices, perDevice).safeParse(defaults[name]).success
    ) {
      ctx.addIssue({
        code: "custom",
        message: "A default is one of its field's choices",
        ...problemParams("default-value"),
        path: [...path, "defaults", name],
      });
    }
  }
}

const descriptorFieldSchema = fieldDataSchema
  .refine((field) => !LEFT_OUT_KINDS.has(field.kind), {
    message: "A component's own field can't be of this kind",
    ...problemParams("field-kind"),
  })
  .superRefine((field, ctx) => {
    // A list's items' choices, with the defaults a new item takes.
    if (field.kind === "list") checkChoices(field.fields, field.defaults, [], ctx, true);
  });

/**
 * What a component says of itself, stored with its source so its fields are known without running
 * it (ADR 0028 point 4): its name, where it goes, its Add panel group, its fields and their
 * defaults, each field as the catalogue describes one.
 */
export const componentDescriptorSchema = z
  .strictObject({
    label: nameSchema(COMPONENT_LABEL_MAX),
    place: z.enum(["section", "element"]),
    category: nameSchema(COMPONENT_CATEGORY_MAX).optional(),
    fields: z
      .record(
        fieldNameSchema.refine(isOwnFieldName, {
          message: "This name is Webforge's own",
          ...problemParams("own-name"),
        }),
        descriptorFieldSchema,
      )
      .refine((fields) => Object.keys(fields).length <= COMPONENT_FIELDS_MAX, {
        message: `A component has at most ${COMPONENT_FIELDS_MAX} fields`,
        ...problemParams("too-many-fields"),
      }),
    defaults: z.record(z.string(), z.unknown()),
  })
  .superRefine((descriptor, ctx) => {
    for (const name of Object.keys(descriptor.defaults)) {
      if (!Object.hasOwn(descriptor.fields, name)) {
        ctx.addIssue({
          code: "custom",
          message: "A default is for one of its fields",
          ...problemParams("stray-default"),
          path: ["defaults", name],
        });
      }
    }
    checkChoices(descriptor.fields, descriptor.defaults, [], ctx, false);
    const size = jsonLength({ fields: descriptor.fields, defaults: descriptor.defaults });
    if (size === undefined) {
      ctx.addIssue({
        code: "custom",
        message: "A default can't be stored",
        ...problemParams("definition"),
        path: ["defaults"],
      });
    } else if (size > COMPONENT_DESCRIPTOR_MAX) {
      ctx.addIssue({
        code: "custom",
        message: "The component's fields are too long",
        ...problemParams("fields-too-long"),
        path: [],
      });
    }
  });

/**
 * `value`'s length as JSON, or undefined where it has none: a value that refers to itself, or a
 * BigInt, which can come over IPC, where a structured clone keeps both. Refused, never thrown, so
 * a check of the site's changes refuses them as the whole site's check does.
 */
export function jsonLength(value: unknown): number | undefined {
  try {
    return JSON.stringify(value).length;
  } catch {
    return undefined;
  }
}

/** What a stored component is, before its type is checked against its id. */
const componentShape = z.strictObject({
  id: componentIdSchema,
  /** How it's placed on a page: always {@link storedComponentType} of its id. */
  type: z.string(),
  /** Its source, TSX: the site's content, never run unless trusted on this computer. */
  source: z.string().max(COMPONENT_SOURCE_MAX),
  descriptor: componentDescriptorSchema,
  /** The version of the components' contract it was written for (ADR 0028): {@link COMPONENT_CONTRACT} then. */
  contract: z.int().positive(),
  /**
   * The person kept it, as made (C12): a label for the list, and never trust. Whether its code
   * runs is decided on this computer, whatever the file says (ADR 0028 point 2).
   */
  kept: z.boolean(),
});

/** See {@link ComponentDraft}. */
export const componentDraftSchema = componentShape.pick({
  source: true,
  descriptor: true,
  contract: true,
});

/** What a site's own component is made of, as whoever makes it writes it: with no id yet. */
export type ComponentDraft = z.infer<typeof componentDraftSchema>;

/** Whether a component's type is made of its id, as {@link storedComponentType} makes it. */
const typeOfItsId = (component: { readonly id: ComponentId; readonly type: string }) =>
  component.type === storedComponentType(component.id);

const TYPE_ISSUE = { message: "A component's type is made of its id", path: ["type"] };

/** One of a site's own components, as its file keeps it. */
export const storedComponentSchema = componentShape.refine(typeOfItsId, TYPE_ISSUE);

/** See {@link storedComponentSchema}. */
export type StoredComponent = z.infer<typeof storedComponentSchema>;

/**
 * Whether `component` is a draft the person hasn't kept (C12, #2170, shows it): a label for the
 * list, and the one reader of `kept`. Never trust: whether its code runs is decided on this
 * computer, whatever the file says (ADR 0028 point 2), so a build never gets `kept` at all
 * ({@link snapshotComponentSchema}).
 */
export const isUnkeptDraft = (component: Pick<StoredComponent, "kept">): boolean => !component.kept;

/**
 * `value` as one of the site's own components its file can keep, or nothing: its own check, and
 * the site's at its place there (`site.components[id]`, two deep), which refuses keys such as
 * `constructor` and nesting deeper than a site may (R14). A component the editor makes is checked
 * by it before it joins the site, so a save never refuses it (C1).
 */
export function storableComponent(value: unknown): StoredComponent | undefined {
  if (documentIssue(value, 2) !== undefined) return undefined;
  const parsed = storedComponentSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** The site's own components by id: the `components` part of its file. */
export const componentsDocSchema = z.record(componentIdSchema, storedComponentSchema);

/**
 * One of a site's own components as a build gets it (`SiteSnapshot.components`): without `kept`,
 * which nothing in a build reads, as it's never trust, and without its source, which no build runs:
 * main has it compiled (C2, #2160), and C5 (#2163) adds the HTML it draws. So each preview's build
 * doesn't carry it to the worker.
 */
export const snapshotComponentSchema = componentShape
  .omit({ kept: true, source: true })
  .refine(typeOfItsId, TYPE_ISSUE);

/** See {@link snapshotComponentSchema}. */
export type SnapshotComponent = z.infer<typeof snapshotComponentSchema>;

/**
 * Why an element of one of the site's own components has nothing to show: its code isn't
 * confirmed on this computer, it can't be drawn with the values it has now, its code is at fault,
 * or it was written for a newer Webforge. Three more are faults of its code that have a name, as
 * a browser would move what it drew out of its place: a list's item in no list, a table's row or
 * cell in no table, and something in a table that's in no cell of it. Or it has more classes than
 * the canvas's stylesheet can be compiled for in time, or asks for a script that isn't offered,
 * or has part of a carousel or of tabs out of its place (#2164).
 */
export const OWN_DRAWING_PROBLEMS = [
  "untrusted",
  "values",
  "code",
  "newer",
  "loose-list-item",
  "loose-table-part",
  "loose-in-table",
  "too-many-classes",
  "unknown-behaviour",
  "misplaced-part",
] as const;

/** One of `OWN_DRAWING_PROBLEMS`. */
export type OwnDrawingProblem = (typeof OWN_DRAWING_PROBLEMS)[number];

/**
 * What came of drawing one element of a site's own components (C4, ADR 0028): its HTML as its code
 * wrote it, not cleaned yet, or why there's none. One object for each answer: what it's cleaned to
 * is kept by it.
 */
export type OwnDrawing = { readonly html: string } | { readonly problem: OwnDrawingProblem };

/** See {@link OwnDrawing}. */
const ownDrawingSchema: z.ZodType<OwnDrawing> = z.union([
  z.strictObject({ html: z.string() }),
  z.strictObject({ problem: z.enum(OWN_DRAWING_PROBLEMS) }),
]);

/** What the site's own components drew, by {@link ownDrawingKey}. */
export type OwnDrawingsByKey = Readonly<Record<string, OwnDrawing>>;

/** See {@link OwnDrawingsByKey}. */
export const ownDrawingsByKeySchema = z.record(z.string(), ownDrawingSchema);

/** A component's fields, as {@link gonePictures} reads them. */
type FieldKinds = Readonly<Record<string, ItemFieldsShape>>;

/** The picture `value` names, if `hasPicture` doesn't know it. */
const goneFrom = (value: unknown, hasPicture: (mediaId: string) => boolean): string | undefined =>
  isRecord(value) && typeof value.mediaId === "string" && !hasPicture(value.mediaId)
    ? value.mediaId
    : undefined;

/**
 * The pictures in `props`, of an element of a component with `fields`, that `hasPicture` doesn't
 * know: deleted from Media since they were chosen. Each with its field's name, a list's for one in
 * its items.
 */
export function gonePictures(
  fields: FieldKinds,
  props: Readonly<Record<string, unknown>>,
  hasPicture: (mediaId: string) => boolean,
): readonly { readonly field: string; readonly mediaId: string }[] {
  return Object.entries(fields).flatMap(([field, def]) => {
    const value = Object.hasOwn(props, field) ? props[field] : undefined;
    const held =
      def.kind === "media"
        ? [value]
        : [...listItemValues(value, itemFieldsOfKind(def, PICTURES))].map((each) => each.value);
    return held.flatMap((each) => {
      const mediaId = goneFrom(each, hasPicture);
      return mediaId === undefined ? [] : [{ field, mediaId }];
    });
  });
}

/**
 * `props`, of an element of a component with `fields`, without the pictures `hasPicture` doesn't
 * know: one deleted from Media counts as not chosen, so the component is told there's none (C5,
 * #2163). A list's item stays, without its picture. The same object when none is gone.
 */
export function withoutGonePictures<Props extends Readonly<Record<string, unknown>>>(
  fields: FieldKinds,
  props: Props,
  hasPicture: (mediaId: string) => boolean,
): Props {
  const kept = (value: unknown) => (goneFrom(value, hasPicture) === undefined ? value : undefined);
  const without = Object.entries(fields).flatMap(([field, def]) => {
    const value = Object.hasOwn(props, field) ? props[field] : undefined;
    const left =
      def.kind === "media"
        ? kept(value)
        : mapListItemValues(value, itemFieldsOfKind(def, PICTURES), (each) => kept(each.value));
    return left === value ? [] : [[field, left]];
  });
  return without.length === 0 ? props : { ...props, ...Object.fromEntries(without) };
}

/**
 * Names what an element of `component` with `props` is drawn from: the component, and its own
 * fields' values as the site stores them. Two elements with the same are drawn alike, whatever their
 * ids: a copy of a shared section has others in a build than in the site it's checked in.
 */
export function ownDrawingKey(
  { type, descriptor }: Pick<StoredComponent, "type" | "descriptor">,
  props: Readonly<Record<string, unknown>>,
): string {
  const values = Object.keys(descriptor.fields).map((name) =>
    Object.hasOwn(props, name) && props[name] !== undefined ? [name, props[name]] : [name],
  );
  return `${type}:${JSON.stringify(values)}`;
}
