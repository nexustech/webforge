import {
  type Breakpoint,
  COMPONENT_LABEL_MAX,
  type ComponentDraft,
  type ComponentId,
  clearEditedExamples,
  eachElement,
  isEmptyValue,
  isKeyOf,
  isRecord,
  isResponsiveValue,
  mapSiteElements,
  type NodeDoc,
  newId,
  nodesShownOn,
  oneLine,
  plainText,
  restoreSite,
  type SiteDoc,
  type StoredComponent,
  sameJson,
  storableComponent,
  storedComponentType,
  withoutEmptyOverrides,
} from "@webforge/model";
import { acceptsFieldValue } from "./field-values.js";
import { type StoredData, shownComponentName, storedDataOf } from "./stored-data.js";

/**
 * What adding one of a site's own components, or changing one, does to the site (C1, ADR 0028):
 * the same for the editor's own steps and an AI's tools (#2169), each making one undo step of it.
 * Nothing here asks, or says whether the code may run.
 */

/** The site's own component `id`, if it has it (never `constructor` and the like). */
export const componentOf = (site: SiteDoc, id: ComponentId): StoredComponent | undefined =>
  isKeyOf(site.components, id) ? site.components[id] : undefined;

/** The one of `site`'s own components placed by `type`, if it has one. */
export const componentOfType = (site: SiteDoc, type: string): StoredComponent | undefined =>
  Object.values(site.components).find((component) => component.type === type);

/** A change to the site's own components: the one it leaves there, and how. */
export type ComponentStep = {
  readonly component: StoredComponent;
  readonly recipe: (draft: SiteDoc) => void;
};

/**
 * `draft` as a new one of a site's own components, its id, and so its type, new; nothing for a draft
 * no file could hold.
 */
export function addedComponent(
  draft: ComponentDraft,
  { kept = false }: { readonly kept?: boolean } = {},
): ComponentStep | undefined {
  const id = newId("component");
  const component = storableComponent({ ...draft, id, type: storedComponentType(id), kept });
  if (component === undefined) return undefined;
  return {
    component,
    recipe: (doc) => {
      doc.components[id] = component;
    },
  };
}

/** How {@link changedComponent} changes one. */
type ChangeOptions = {
  readonly kept?: boolean;
  /** Each use of it as it's left, given it with what still fits, and the component as data. */
  readonly use?: (node: NodeDoc, component: StoredData) => NodeDoc;
};

/**
 * `site`'s own component `old` with a new source, descriptor and contract number together (ADR 0028
 * point 4). Each use of it, anywhere in the site, loses the values the new descriptor can't hold
 * ({@link fieldsLosing}). Its place stays: a section's uses are where sections go, an element's
 * where elements go, so a change of place is a new component. `kept` left out stays as it was.
 * `unchanged` when it's all as it was; nothing for a change of place, or one no file could hold.
 */
export function changedComponent(
  site: SiteDoc,
  old: StoredComponent,
  change: ComponentDraft,
  { kept = old.kept, use = (node) => node }: ChangeOptions = {},
): ComponentStep | "unchanged" | undefined {
  if (change.descriptor.place !== old.descriptor.place) return undefined;
  if (
    change.source === old.source &&
    change.contract === old.contract &&
    kept === old.kept &&
    sameJson(change.descriptor, old.descriptor)
  ) {
    return "unchanged";
  }
  // Only these: whatever else the object carries (an id, `kept`) is never taken from it.
  const component = storableComponent({
    ...old,
    source: change.source,
    descriptor: change.descriptor,
    contract: change.contract,
    kept,
  });
  if (component === undefined) return undefined;
  const before = storedDataOf(old).fields;
  const data = storedDataOf(component);
  const cleaned = mapSiteElements(site, (node) =>
    node.type === old.type ? use(withValuesFor(node, before, data.fields), data) : node,
  );
  return {
    component,
    recipe: (doc) => {
      // The elements as a whole, the one component by itself: a step holds only what changed.
      restoreSite(doc, cleaned);
      doc.components[old.id] = component;
    },
  };
}

/**
 * A name as it's compared: as the Add panel shows it, whatever its case, and however its accents
 * are stored. Only what looks the same: “Team²” isn't “Team2”, and a file's component replaces the
 * one that has its name.
 */
const compared = (descriptor: StoredComponent["descriptor"]) =>
  shownComponentName(descriptor).normalize("NFC").toLocaleLowerCase();

/** The one of `site`'s own components with this very `source`, if it has one. */
export const componentWithSource = (site: SiteDoc, source: string): StoredComponent | undefined =>
  Object.values(site.components).find((component) => component.source === source);

/** Those of `site`'s own components with the name `descriptor` gives, for the same place. */
export const componentsNamed = (
  site: SiteDoc,
  descriptor: StoredComponent["descriptor"],
): readonly StoredComponent[] =>
  Object.values(site.components).filter(
    (component) =>
      component.descriptor.place === descriptor.place &&
      compared(component.descriptor) === compared(descriptor),
  );

/** How many uses a component has, and how many pages show one. */
export type ComponentReach = { readonly uses: number; readonly pages: number };

/** How many uses `site` has of the component `type`, wherever they're kept. */
export function usesOf(site: SiteDoc, type: string): number {
  let uses = 0;
  eachElement(site, (node) => {
    if (node.type === type) uses += 1;
  });
  return uses;
}

/**
 * How much of `site` uses its own component `component`: its uses, wherever they're kept, and the
 * pages that show one, in their own content, the Header or Footer, a copy of a shared section or a
 * post's design.
 */
export function componentReach(
  site: SiteDoc,
  { type }: Pick<StoredComponent, "type">,
): ComponentReach {
  const uses = usesOf(site, type);
  if (uses === 0) return { uses, pages: 0 };
  const pages = Object.values(site.pages).filter(({ id }) =>
    nodesShownOn(site, id).some((node) => node.type === type),
  ).length;
  return { uses, pages };
}

/** A component's fields, as its list of components has them, or a list field's item fields. */
type Fields = ReturnType<typeof storedDataOf>["fields"];

/** What `fields`, or an element's values, has as its own at `name` (never `constructor` and the like). */
const fieldIn = <T>(fields: Readonly<Record<string, T>>, name: string): T | undefined =>
  Object.hasOwn(fields, name) ? fields[name] : undefined;

/**
 * `value`, held by a field that was `old` and is `field` now, as the new field keeps it, or
 * undefined where it goes: the field went, or is new (whatever the element held under its name was
 * never checked, or cleaned, as its kind: S23), or changed kind, even to one that would take the
 * value (text that becomes rich text was never cleaned as rich text), or can't hold it. A list
 * keeps its items, each with what fits its item fields by the same rules.
 */
function valueFor(
  value: unknown,
  old: Fields[string] | undefined,
  field: Fields[string] | undefined,
): unknown {
  if (old === undefined || field === undefined || old.kind !== field.kind) return undefined;
  const kept =
    old.kind === "list" && field.kind === "list" && Array.isArray(value)
      ? itemsFor(value, old.fields, field.fields)
      : value;
  return fitting(field, kept);
}

/**
 * `value` as `field` can hold it, or undefined. A value set per device keeps the devices whose
 * part still fits, as long as Desktop's does, which the others fall back to; a field that's no
 * longer per device keeps Desktop's alone.
 */
function fitting(field: Fields[string], value: unknown): unknown {
  if (acceptsFieldValue(field, value, { responsive: field.responsive === true })) return value;
  if (!isResponsiveValue(value)) return undefined;
  // A hand-made file's `{ "$responsive": null }` has no devices: nothing in it fits.
  const parts: unknown = value.$responsive;
  if (typeof parts !== "object" || parts === null) return undefined;
  const { desktop, tablet, mobile } = parts as Partial<Record<Breakpoint, unknown>>;
  const fits = (part: unknown) =>
    part !== undefined && acceptsFieldValue(field, part, { responsive: false });
  if (!fits(desktop)) return undefined;
  if (field.responsive !== true) return desktop;
  // Plain again when only Desktop's is left, as the Edit panel stores it.
  return withoutEmptyOverrides({
    $responsive: {
      desktop,
      ...(fits(tablet) ? { tablet } : {}),
      ...(fits(mobile) ? { mobile } : {}),
    },
  });
}

/** `items` of a list, each with what fits the item fields `after` (see {@link valueFor}). */
function itemsFor(items: readonly unknown[], before: Fields, after: Fields): readonly unknown[] {
  let changed = false;
  const next = items.map((item) => {
    if (!isRecord(item)) return item;
    const values = valuesFor(item, before, after, { strict: true });
    if (values !== item) changed = true;
    return values;
  });
  return changed ? next : items;
}

/**
 * `values` (an element's props, or a list item) with what fits fields `after`, the fields having
 * been `before` (see {@link valueFor}). An element's other props (`id` and the like) stay. An
 * item, `strict`, keeps nothing else but its `id`: its list takes no key its fields don't name, so
 * one left in it (from a paste of an older copy, say) would lose the whole list. `values` itself
 * when nothing goes.
 */
function valuesFor(
  values: Readonly<Record<string, unknown>>,
  before: Fields,
  after: Fields,
  { strict = false }: { readonly strict?: boolean } = {},
): Readonly<Record<string, unknown>> {
  let next: Record<string, unknown> | undefined;
  for (const [name, value] of Object.entries(values)) {
    const old = fieldIn(before, name);
    const field = fieldIn(after, name);
    if (old === undefined && field === undefined && (!strict || name === "id")) continue;
    const kept = valueFor(value, old, field);
    if (kept === value) continue;
    next ??= { ...values };
    if (kept === undefined) delete next[name];
    else next[name] = kept;
  }
  return next ?? values;
}

/** `node` with what fits the fields `after` of the component it uses, which were `before`. */
function withValuesFor(node: NodeDoc, before: Fields, after: Fields): NodeDoc {
  const values = valuesFor(node.props, before, after);
  if (values === node.props) return node;
  const props = { ...values } as NodeDoc["props"];
  // An example's mark goes with the text it was on (#1228).
  for (const name of Object.keys(before)) {
    clearEditedExamples(props, name, fieldIn(node.props, name), fieldIn(props, name));
  }
  return { ...node, props };
}

/**
 * Whether `value`, held by `field`, is nothing a person would miss: rich text is empty when there's
 * nothing in it to read, as it's drawn (`placedValue`): one that's been emptied is `<p></p>`.
 */
const holdsNothing = (field: Fields[string], value: unknown): boolean =>
  isEmptyValue(value) ||
  (field.kind === "richtext" && typeof value === "string" && plainText(value) === "");

/**
 * `value`, held by `field`, a list's with only what's filled in in its items: each has a value for a
 * field left empty, and one pasted from an older copy may have some no field names, which nothing
 * shows.
 */
const filledIn = (field: Fields[string], value: unknown): unknown =>
  field.kind === "list" && Array.isArray(value)
    ? value.map((item: unknown) =>
        isRecord(item)
          ? Object.fromEntries(
              Object.entries(item).filter(([name, part]) => {
                const itemField = fieldIn(field.fields, name);
                return name === "id" || (itemField !== undefined && !holdsNothing(itemField, part));
              }),
            )
          : item,
      )
    : value;

/**
 * The labels of the fields of `site`'s own component `component` that hold something, in any use of
 * it, that `descriptor` in its place would keep only some of, or none: each once, in the fields'
 * order.
 */
export function fieldsLosing(
  site: SiteDoc,
  component: StoredComponent,
  descriptor: StoredComponent["descriptor"],
): readonly string[] {
  const before = storedDataOf(component).fields;
  const after = storedDataOf({ ...component, descriptor }).fields;
  const losing = new Set<string>();
  eachElement(site, (node) => {
    if (node.type !== component.type) return;
    for (const [name, field] of Object.entries(before)) {
      const value = filledIn(field, fieldIn(node.props, name));
      if (holdsNothing(field, value)) continue;
      if (valueFor(value, field, fieldIn(after, name)) !== value) losing.add(name);
    }
  });
  const labels = Object.entries(component.descriptor.fields).flatMap(([name, { label }]) =>
    losing.has(name) ? [oneLine(label, COMPONENT_LABEL_MAX)] : [],
  );
  return [...new Set(labels)];
}
