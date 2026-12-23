import { linkValueSchema } from "@webforge/model";
import {
  type Catalogue,
  type CatalogueComponent,
  type CatalogueField,
  fieldValueSchema,
  SHARED_STYLE_FIELDS,
} from "@webforge/site-components/catalogue-data";
import { z } from "zod";

/** The catalogue resource's address: a shared value schema's `$ref` points into it (#1480). */
const CATALOGUE_URI = "webforge://catalogue";

/** Where a component goes, as AI apps place them: never the Header or Footer (`layout`). */
export type Place = "section" | "element" | "child";

/** A component type at a glance (AIB-1): what `components` lists. */
export type ComponentSummary = {
  readonly type: string;
  /** What the Add panel calls it: "Hero". */
  readonly label: string;
  readonly place: Place;
  /** The Add panel's group for it: "Text", "Media"… */
  readonly category?: string;
};

/** A field as an AI app reads it: its kind, label and help, and its value's JSON Schema. */
type FieldDetail = {
  readonly kind: string;
  readonly label: string;
  readonly help?: string;
  /** What its value may be; none for a slot, which holds elements instead. */
  readonly schema?: unknown;
  /** For a slot: the types it takes that AI apps may add, or the place they have. */
  readonly takes?: readonly string[] | Place;
};

/**
 * A component type in full: its fields, presets and defaults, as `addNode` takes them. Its own
 * fields only, unless asked for its styles too: the styling fields it shares with others are named
 * in `styleFields`, and `styleFields` (the query) or the catalogue resource defines them once
 * (#1250).
 */
export type ComponentDetail = ComponentSummary & {
  readonly fields: Readonly<Record<string, FieldDetail>>;
  /** The shared styling fields it has, by name, when they aren't in `fields`. */
  readonly styleFields?: readonly string[];
  readonly presets?: readonly { readonly id: string; readonly label: string }[];
  readonly defaults: Readonly<Record<string, unknown>>;
};

/** Whether field `name` is one of the styling fields components share (#1250). */
export const isSharedStyleField = (name: string) => Object.hasOwn(SHARED_STYLE_FIELDS, name);

/** The styling fields components share, each once, as `fields` would give them (#1250). */
export function styleFieldDetails(): Record<string, FieldDetail> {
  return Object.fromEntries(
    // None is a slot, so no list of types is read from a catalogue.
    Object.entries(SHARED_STYLE_FIELDS).map(([name, field]) => [name, fieldDetail({}, field)]),
  );
}

/** Whether AI apps keep away from `component`: Custom Code and Advanced mode's own (R10). */
export const offLimits = (component: CatalogueComponent) =>
  component.advancedOnly === true || Object.values(component.fields).some((f) => f.kind === "code");

/**
 * Value schemas many fields share, each defined once (#1480): a link's, about 1,700 characters,
 * which every link field, and a link in a list's items, would otherwise spell out.
 */
const SHARED_VALUE_SCHEMAS: Readonly<Record<string, z.ZodType>> = { link: linkValueSchema };

/**
 * {@link SHARED_VALUE_SCHEMAS} by schema. A registry follows a schema's copies (`.describe()`,
 * `.meta()`) to it; a wrapper (`.optional()`, `.nullable()`, `.default()`) holds it as it is.
 */
const SHARED_VALUES = z.registry<{ readonly name: string }>();
for (const [name, schema] of Object.entries(SHARED_VALUE_SCHEMAS))
  SHARED_VALUES.add(schema, { name });

/** What a field's schema says of itself, kept beside a shared schema's `$ref`. */
const ANNOTATIONS = new Set(["title", "description", "default", "examples", "deprecated"]);

/** Where a shared value schema is defined: the catalogue resource's `valueSchemas` (#1480). */
export const valueSchemaRef = (name: string) => `${CATALOGUE_URI}#/valueSchemas/${name}`;

/**
 * Each shared value schema in full, once: the `valueSchemas` query and the catalogue resource.
 * Diagnostics names that query by a link alone ("Reading where a link can go"): another schema here
 * changes that name too (`diagnostics.name.tool.valueSchemas`).
 */
export function valueSchemaDetails(): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(SHARED_VALUE_SCHEMAS).map(([name, schema]) => [
      name,
      z.toJSONSchema(schema, { unrepresentable: "any" }),
    ]),
  );
}

/**
 * A field's value schema as JSON Schema, for an AI app to read; none when it can't be one. A
 * shared value schema, such as a link's, is a `$ref` to its one definition wherever it is in it
 * (#1480), beside what the field says of itself.
 */
export function jsonSchema(schema: z.ZodType): unknown {
  try {
    return z.toJSONSchema(schema, {
      unrepresentable: "any",
      override: ({ zodSchema, jsonSchema: json }) => {
        const shared = SHARED_VALUES.get(zodSchema);
        if (shared === undefined) return;
        const own = json as Record<string, unknown>;
        for (const key of Object.keys(own)) if (!ANNOTATIONS.has(key)) delete own[key];
        own.$ref = valueSchemaRef(shared.name);
      },
    });
  } catch {
    return undefined;
  }
}

/**
 * The types AI apps may add, in `catalogue`'s order (the site's, #2158): not the Header, Footer or
 * Custom Code.
 */
export function usableComponents(
  catalogue: Catalogue,
): readonly (readonly [string, CatalogueComponent])[] {
  return Object.entries(catalogue).filter(
    ([, component]) => component.place !== "layout" && !offLimits(component),
  );
}

const summaryOf = (type: string, component: CatalogueComponent): ComponentSummary => ({
  type,
  label: component.label,
  place: component.place as Place,
  ...(component.category === undefined ? {} : { category: component.category }),
});

const fieldDetail = (catalogue: Catalogue, field: CatalogueField): FieldDetail => ({
  kind: field.kind,
  label: field.label,
  ...(field.help === undefined ? {} : { help: field.help }),
  ...(field.kind === "slot"
    ? {
        takes:
          field.allow?.filter((type) => {
            const component = catalogue[type];
            return component !== undefined && !offLimits(component);
          }) ?? ((field.accepts ?? "element") as Place),
      }
    : { schema: jsonSchema(fieldValueSchema(field)) }),
});

/** `catalogue`'s usable components, at a glance, `place`'s only when given. */
export function componentSummaries(catalogue: Catalogue, place?: Place): ComponentSummary[] {
  return usableComponents(catalogue)
    .filter(([, component]) => place === undefined || component.place === place)
    .map(([type, component]) => summaryOf(type, component));
}

/**
 * Component `type`, if AI apps may add it: its own fields in full, and the shared styling fields
 * it has by name; with `styles`, those in full too, as before #1250.
 */
export function componentDetail(
  catalogue: Catalogue,
  type: string,
  { styles = false }: { readonly styles?: boolean } = {},
): ComponentDetail | undefined {
  const component = Object.hasOwn(catalogue, type) ? catalogue[type] : undefined;
  if (component === undefined || component.place === "layout" || offLimits(component)) {
    return undefined;
  }
  const fields = Object.entries(component.fields).filter(([, field]) => field.kind !== "code");
  const shared = styles ? [] : fields.filter(([name]) => isSharedStyleField(name));
  const own = styles ? fields : fields.filter(([name]) => !isSharedStyleField(name));
  return {
    ...summaryOf(type, component),
    fields: Object.fromEntries(own.map(([name, field]) => [name, fieldDetail(catalogue, field)])),
    ...(shared.length === 0 ? {} : { styleFields: shared.map(([name]) => name) }),
    ...(component.presets === undefined
      ? {}
      : { presets: component.presets.map(({ id, label }) => ({ id, label })) }),
    defaults: styles
      ? component.defaults
      : Object.fromEntries(
          Object.entries(component.defaults).filter(([name]) => !isSharedStyleField(name)),
        ),
  };
}

/**
 * The catalogue as an MCP resource (AIB-1): every type AI apps may add, in full, by type. Read
 * once by an app that reads resources, rather than asking `components` type by type. The open
 * site's list answers it, its own components included; with no site open, the built-in list does
 * (#2158).
 */
export const CATALOGUE_RESOURCE = {
  uri: CATALOGUE_URI,
  name: "catalogue",
  title: "The component catalogue",
  description:
    "Every section and element type an AI app may add to the site open in the app, its own components included (with no site open, the app's built-in ones), by type (components): its place, label, category, own fields (kind, label, help, JSON Schema of the value; a slot's types), the shared styling fields it has by name, presets and defaults, as addNode and updateFields take them. The shared styling fields are defined once, in styleFields, and the value schemas many fields share, such as a link's, in valueSchemas: a field's schema names one with a $ref into this resource.",
  mimeType: "application/json",
} as const;

/** Each catalogue's resource text, made once: the same list gives the same text. */
const resourceTexts = new WeakMap<Catalogue, string>();

/** {@link CATALOGUE_RESOURCE}'s content, of `catalogue`: the open site's (#2158). */
export function catalogueResourceText(catalogue: Catalogue): string {
  const kept = resourceTexts.get(catalogue);
  if (kept !== undefined) return kept;
  const text = resourceTextOf(catalogue);
  resourceTexts.set(catalogue, text);
  return text;
}

function resourceTextOf(catalogue: Catalogue): string {
  return JSON.stringify({
    styleFields: styleFieldDetails(),
    valueSchemas: valueSchemaDetails(),
    components: Object.fromEntries(
      usableComponents(catalogue).map(([type]) => [type, componentDetail(catalogue, type)]),
    ),
  });
}
