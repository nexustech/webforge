import {
  type CollectionId,
  type ElementPlace,
  eachElement,
  type ItemPlace,
  isCollectionIn,
  isDraftPage,
  isPageIn,
  isSharedSectionIn,
  itemFieldsOfKind,
  listItemValues,
  type NodeDoc,
  type NotDrawn,
  type SharedSectionId,
  type SiteDoc,
  shownSharedSections,
  unusedInDesign,
  valuesWithLook,
} from "@webforge/model";
import {
  type CatalogueComponent,
  type CatalogueField,
  type HidingParent,
  hiddenFieldsOf,
  hideableFieldsOf,
} from "@webforge/site-components/catalogue-data";
import type { CheckInput, FindingPlace } from "./types.js";

/** A list's item, for a finding in it to be told from its neighbours', and its row to be opened. */
type PlacedItem = ItemPlace & {
  /** The kind of the item's field. */
  readonly kind: string | undefined;
};

/** An element the export writes, and where it is. */
export type PlacedElement = {
  readonly on: ElementPlace;
  readonly node: NodeDoc;
  /** The elements holding it, outermost first: what it's drawn on (#670). Only during the visit. */
  readonly ancestors: readonly NodeDoc[];
};

/** A field's value on one. */
export type PlacedValue = PlacedElement & {
  /** The field's name; `items.2.text` for a list item's field. */
  readonly field: string;
  /** For a value in a list's item: the item. */
  readonly item?: PlacedItem;
  readonly value: unknown;
  /** The value is its kind's look's (3.12), not the element's own: fix it in the theme (#670). */
  readonly fromLook?: true;
};

/** The shared sections a page shows a copy of: the others aren't exported (F-ED-23, #2872). */
function placedSharedSections(site: SiteDoc): ReadonlySet<SharedSectionId> {
  return new Set(Object.values(site.pages).flatMap(({ doc }) => shownSharedSections(doc.content)));
}

/** The collections with an item that isn't a draft: the others' designs aren't exported (#936). */
function publishedDesigns(site: SiteDoc): ReadonlySet<CollectionId> {
  return new Set(
    Object.values(site.pages).flatMap((page) =>
      page.collection !== undefined && !isDraftPage(site, page) ? [page.collection] : [],
    ),
  );
}

/**
 * Whether what is kept `on` is exported: the Header, the Footer and pages are; a shared section
 * only while a page shows a copy of it, and a collection's design (#936) while it has an item that
 * isn't a draft. Made once for a check of `site`.
 */
export function exportedPlaces(site: SiteDoc): (on: ElementPlace | "menu") => boolean {
  const placed = placedSharedSections(site);
  const designs = publishedDesigns(site);
  return (on) =>
    on === "menu" ||
    on === "header" ||
    on === "footer" ||
    isPageIn(site.pages, on) ||
    (isSharedSectionIn(site.sharedSections, on) && placed.has(on)) ||
    (isCollectionIn(site.collections, on) && designs.has(on));
}

/** What a walk can ask for: fields of a kind, or those a component says hold a rating (#1532). */
type Wanted = CatalogueField["kind"] | "rating";

/**
 * Which of a component's fields a walk for some kinds visits, in the component's order: a field of
 * one of the kinds, and a list field whose items have such fields (`items`), or both.
 */
type FieldPlan = readonly {
  readonly name: string;
  readonly visit: boolean;
  readonly items: readonly string[];
  /** Whether a layout or other values can hide it (#670): only then is that worked out. */
  readonly mayHide: boolean;
}[];

/**
 * Each catalogue's plans, by the kinds asked for and the component type: worked out once, so a
 * check walks only the fields it reads, as the panel's frame budget needs (ADR 0016, #628).
 */
const PLANS = new WeakMap<CheckInput["catalogue"], Map<string, Map<string, FieldPlan>>>();

/** The fields of `type` of one of `wanted`'s kinds, and its list fields' items' such fields. */
function planFor(
  catalogue: CheckInput["catalogue"],
  wanted: ReadonlySet<string>,
  kindsKey: string,
  type: string,
): FieldPlan {
  let byKinds = PLANS.get(catalogue);
  if (byKinds === undefined) {
    byKinds = new Map();
    PLANS.set(catalogue, byKinds);
  }
  let byType = byKinds.get(kindsKey);
  if (byType === undefined) {
    byType = new Map();
    byKinds.set(kindsKey, byType);
  }
  let plan = byType.get(type);
  if (plan === undefined) {
    const component = catalogue[type];
    const mayHide = component === undefined ? new Set<string>() : hideableFieldsOf(component);
    plan = Object.entries(catalogue[type]?.fields ?? {}).flatMap(([name, field]) => {
      const visit =
        wanted.has(field.kind) ||
        (wanted.has("rating") && component?.ratings?.includes(name) === true);
      const items = itemFieldsOfKind(field, wanted);
      return visit || items.length > 0 ? [{ name, visit, items, mayHide: mayHide.has(name) }] : [];
    });
    byType.set(type, plan);
  }
  return plan;
}

/**
 * `parent`, the element holding another, as the export draws it: its type, and its values, its own,
 * else its kind's look, else its defaults. A Table row's cells follow its Table's Columns (6.16c),
 * and a section in a Footer column draws without its frame (#1334).
 */
function parentOf(
  catalogue: CheckInput["catalogue"],
  parent: NodeDoc | undefined,
  looks: SiteDoc["theme"]["looks"],
): HidingParent | undefined {
  if (parent === undefined) return undefined;
  return {
    type: parent.type,
    values: {
      ...catalogue[parent.type]?.defaults,
      ...valuesWithLook(parent.props, looks?.[parent.type]),
    },
  };
}

/** The fields of `node`, of `component`, that aren't drawn with `values` in what holds it (#670). */
const hiddenIn = (
  catalogue: CheckInput["catalogue"],
  component: CatalogueComponent,
  values: Readonly<Record<string, unknown>>,
  ancestors: readonly NodeDoc[],
  looks: SiteDoc["theme"]["looks"],
) =>
  hiddenFieldsOf(
    component,
    { ...component.defaults, ...values },
    parentOf(catalogue, ancestors.at(-1), looks),
  );

/**
 * Whether `field` of `node`, kept `on`, is one its place doesn't use, whatever its values: a
 * picture's link in a Blog's design, which the export leaves out (#3032). The Edit panel hides it by
 * a function (`shownWhen`), which the catalogue's data doesn't hold.
 */
export const unusedThere = (
  { collections }: Pick<SiteDoc, "collections">,
  { node, on }: Pick<PlacedElement, "node" | "on">,
  field: string,
): boolean => unusedInDesign(node, field) && isCollectionIn(collections, on);

/** Each component's fields that can be hidden, worked out once, as {@link PLANS} are. */
const HIDEABLE = new WeakMap<CatalogueComponent, ReadonlySet<string>>();

function canHide(component: CatalogueComponent, field: string): boolean {
  let fields = HIDEABLE.get(component);
  if (fields === undefined) {
    fields = hideableFieldsOf(component);
    HIDEABLE.set(component, fields);
  }
  return fields.has(field);
}

/**
 * For the model's walks of a site's links and text (`eachLink`, `findUnderlinedText`): the fields
 * {@link eachFieldValue} leaves out as not drawn, so every rule reads the same (#1598). What's
 * hidden is worked out only for a field that can be, as few can (ADR 0022).
 */
export function notDrawnIn({ site, catalogue }: CheckInput): NotDrawn {
  const { looks } = site.theme;
  return (node, ancestors, field, on) => {
    if (unusedThere(site, { node, on }, field)) return true;
    const component = catalogue[node.type];
    if (component === undefined || !canHide(component, field)) return false;
    const values = valuesWithLook(node.props, looks?.[node.type]);
    return hiddenIn(catalogue, component, values, ancestors, looks).has(field);
  };
}

/**
 * Calls `visit` with each value of a field of one of `kinds` on the site's elements, as the
 * catalogue describes them, list items' fields included. A field the element doesn't set itself
 * reads its kind's look in the theme, as the export draws it (#670). Hidden elements, and shared
 * sections no page holds, are left out: the export leaves them out too. Only the fields of those
 * kinds are read, as each type's plan has them (#628). `element` is called with each element before
 * its values, for a rule that asks something of the whole element in the same walk (#2980).
 */
export function eachFieldValue(
  { site, catalogue }: CheckInput,
  kinds: readonly Wanted[],
  visit: (placed: PlacedValue) => void,
  element?: (placed: PlacedElement) => void,
): void {
  const wanted = new Set<string>(kinds);
  const kindsKey = [...wanted].sort().join(",");
  const exported = exportedPlaces(site);
  const { looks } = site.theme;
  eachElement(
    site,
    (node, on, ancestors) => {
      if (!exported(on)) return;
      element?.({ on, node, ancestors });
      const plan = planFor(catalogue, wanted, kindsKey, node.type);
      if (plan.length === 0) return;
      const component = catalogue[node.type];
      const look: Readonly<Record<string, unknown>> | undefined = looks?.[node.type];
      // The one rule the export draws by: its own value, else its kind's look.
      const values = valuesWithLook(node.props, look);
      // A field its layout or values leave unused isn't drawn, nor exported: nor checked (#670).
      // Worked out only for a field that can be hidden and has a value, as few do.
      let hidden: ReadonlySet<string> | undefined;
      // In the component's order, a list's items where the list is, as before the plans (#628).
      for (const { name, visit: wantedField, items, mayHide } of plan) {
        const value = values[name];
        if (value === undefined || unusedThere(site, { node, on }, name)) continue;
        if (mayHide && component !== undefined) {
          hidden ??= hiddenIn(catalogue, component, values, ancestors, looks);
          if (hidden.has(name)) continue;
        }
        if (wantedField) {
          visit(
            node.props[name] === undefined
              ? { on, node, ancestors, field: name, value, fromLook: true }
              : { on, node, ancestors, field: name, value },
          );
        }
        if (items.length === 0) continue;
        const list = component?.fields[name];
        const itemKinds = list?.kind === "list" ? list.fields : {};
        for (const { index, id, field, value: held } of listItemValues(value, items)) {
          visit({
            on,
            node,
            ancestors,
            field: `${name}.${index}.${field}`,
            item: { list: name, index, id, field, kind: itemKinds[field]?.kind },
            value: held,
          });
        }
      }
    },
    { skipHidden: true },
  );
}

/** The kinds of field an item has had only since #2942, whose findings are keyed by its id. */
const KEYED_BY_ID: ReadonlySet<string | undefined> = new Set(["media", "link", "richtext"]);

/**
 * What tells a field of a list's item from every other of its element's, in a finding's key: by the
 * item's id, so what's ignored stays so as the items are moved.
 */
export const itemKey = ({ list, index, id, field }: ItemPlace): string =>
  `${list}/${id ?? `#${index}`}/${field}`;

/**
 * A finding's key for a field of an element: unique in the site, as long as the element lasts. A
 * text in a list's item keeps the key it has had, by the item's place: a site stores those ignored.
 */
export const fieldKey = ({ on, node, field, item }: PlacedValue): string =>
  `${on}/${node.props.id}/${item !== undefined && KEYED_BY_ID.has(item.kind) ? itemKey(item) : field}`;

/** Where a placed value is, for the panel to jump to its element, and to the list's item it's in. */
export const elementPlace = ({
  on,
  node,
  item,
}: Pick<PlacedValue, "on" | "node" | "item">): FindingPlace => ({
  kind: "element",
  on,
  nodeId: node.props.id,
  ...placeInItem(item),
});

/** The item of a place in the list's item `item`, with no id for one that has none to find it by. */
export const placeInItem = (
  item: ItemPlace | undefined,
): Pick<Extract<FindingPlace, { kind: "element" }>, "item"> =>
  item === undefined
    ? {}
    : {
        item: {
          list: item.list,
          index: item.index,
          ...(item.id === undefined ? {} : { id: item.id }),
          field: item.field,
        },
      };

/** The text of rich text's `html`, as a visitor reads it: the model's, which commands share. */
export { plainText } from "@webforge/model";
