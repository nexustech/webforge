import { plural, t } from "@webforge/i18n";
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
  oneLine,
  plainText,
  restoreSite,
  type SiteDoc,
  type StoredComponent,
  sameJson,
  storableComponent,
  storedComponentType,
} from "@webforge/model";
import { acceptsFieldValue, shownComponentName, storedDataOf } from "@webforge/site-components";
import type { EditorSession } from "./editor-session.js";
import { normalised } from "./responsive-value.js";
import { selectedIds, withSelected } from "./selection.js";
import { nodesShownOn } from "./shared-layout.js";
import { copySelection } from "./shared-sections.js";

/**
 * A site's own components in the editor (C1, ADR 0028): adding, changing, keeping and removing one,
 * each one step Undo takes back, named by the component's own name. Adding one from a file (C7,
 * #2165) and the Add panel's Delete call them; C10, C11 (#2169) and C12 (#2170) will, each asking
 * first where it should.
 * Version History's restore changes the part too, through `restoreSite`.
 *
 * Each gives the editor another list of components, which draws the canvas anew: so each sends the
 * text being typed first (`sendHeldText`), then reads the site and edits straight after, nothing
 * awaited between. What was typed is its own step, before this one (#2159).
 */

/** The id of every element in `site`, wherever it's kept, a copy of a shared section included. */
function elementIds(site: SiteDoc): Set<string> {
  const ids = new Set<string>();
  eachElement(site, (node) => ids.add(node.props.id));
  return ids;
}

/** The parts of an editor session these use. */
type ComponentSession = Pick<EditorSession, "history" | "ui" | "edit" | "sendHeldText">;

/** The site's own component `id`, if it has it (never `constructor` and the like). */
export const componentOf = (site: SiteDoc, id: ComponentId): StoredComponent | undefined =>
  isKeyOf(site.components, id) ? site.components[id] : undefined;

/** How {@link addComponent} adds one, and {@link changeComponent} changes one. */
type StepOptions = {
  /** Kept, as one the person took from a file is (C7). Left out, a new one isn't (C12), and another stays as it was. */
  readonly kept?: boolean;
  /** Read just before the step: `false` for a site it no longer belongs in, which stays as it is. */
  readonly fits?: (site: SiteDoc) => boolean;
  /** Its step's label, when it isn't "Added “Price card”" or "Changed “Price card”". */
  readonly label?: string;
  /** Says the step in a notice, with Undo. */
  readonly announce?: boolean;
};

/**
 * Adds `draft` as one of the site's own components in one step ("Added “Price card”"). Its id, and
 * so its type, are new. Returns its id, or nothing for a draft no file could hold, or that doesn't
 * fit ({@link StepOptions}).
 */
export async function addComponent(
  session: ComponentSession,
  draft: ComponentDraft,
  { kept = false, fits, label, announce = false }: StepOptions = {},
): Promise<ComponentId | undefined> {
  await session.sendHeldText();
  if (fits?.(session.history.document.getState()) === false) return undefined;
  const id = newId("component");
  const component = storableComponent({
    ...draft,
    id,
    type: storedComponentType(id),
    kept,
  });
  if (component === undefined) return undefined;
  session.edit(
    "insert",
    label ?? t("history.addedComponent", { name: shownComponentName(component.descriptor) }),
    (doc) => {
      doc.components[id] = component;
    },
    { announce },
  );
  return id;
}

/** How many uses a component has, and how many pages show one. */
type ComponentReach = { readonly uses: number; readonly pages: number };

/** How many uses `site` has of the component `type`, wherever they're kept. */
function usesOf(site: SiteDoc, type: string): number {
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
  return normalised({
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

/**
 * Gives component `id` a new source, descriptor and contract number together (ADR 0028 point 4), in
 * one step ("Changed “Price card”"). Each use of it, anywhere in the site, loses the values the new
 * descriptor can't hold ({@link fieldsLosing}), in the same step. Its place stays: a section's uses
 * are where sections go, an element's where elements go, so a change of place is a new component.
 * Returns whether it changed: not for a component the site lacks, a change of place, a change no
 * file could hold, or one that doesn't fit ({@link StepOptions}).
 */
export async function changeComponent(
  session: ComponentSession,
  id: ComponentId,
  change: ComponentDraft,
  { kept, fits, label, announce = false }: StepOptions = {},
): Promise<boolean> {
  await session.sendHeldText();
  const site = session.history.document.getState();
  if (fits?.(site) === false) return false;
  const old = componentOf(site, id);
  if (old === undefined) return false;
  if (change.descriptor.place !== old.descriptor.place) return false;
  // Nothing to change: no step (as keepComponent).
  if (
    change.source === old.source &&
    change.contract === old.contract &&
    (kept ?? old.kept) === old.kept &&
    sameJson(change.descriptor, old.descriptor)
  ) {
    return true;
  }
  // Only these: whatever else the object carries (an id, `kept`) is never taken from it.
  const next = storableComponent({
    ...old,
    source: change.source,
    descriptor: change.descriptor,
    contract: change.contract,
    kept: kept ?? old.kept,
  });
  if (next === undefined) return false;
  const before = storedDataOf(old).fields;
  const after = storedDataOf(next).fields;
  const cleaned = mapSiteElements(site, (node) =>
    node.type === old.type ? withValuesFor(node, before, after) : node,
  );
  session.edit(
    "props",
    label ?? t("history.changedComponent", { name: shownComponentName(next.descriptor) }),
    (doc) => {
      // The elements as a whole, the one component by itself: a step holds only what changed.
      restoreSite(doc, cleaned);
      doc.components[id] = next;
    },
    { announce },
  );
  return true;
}

/**
 * Marks component `id` kept, as the person made it (C12's _Keep_), in one step ("Kept “Price
 * card”"). A label only: whether its code runs is decided on this computer (ADR 0028 point 2).
 * Returns whether the site has it.
 */
export async function keepComponent(session: ComponentSession, id: ComponentId): Promise<boolean> {
  await session.sendHeldText();
  const component = componentOf(session.history.document.getState(), id);
  if (component === undefined) return false;
  if (component.kept) return true;
  session.edit(
    "props",
    t("history.keptComponent", { name: shownComponentName(component.descriptor) }),
    (doc) => {
      const entry = doc.components[id];
      if (entry !== undefined) entry.kept = true;
    },
  );
  return true;
}

/**
 * Removes component `id` and every use of it, wherever it is (pages, the Header and Footer, shared
 * sections and collections' designs), in one step ("Deleted “Price card” and its 4 uses") that Undo
 * takes back whole. A selection that goes with it is cleared. Returns whether it went.
 *
 * `confirm` asks first, given it and how much of the site uses it (none asks nothing). It's asked
 * once the text being typed is sent, so the step comes as it answers, with nothing awaited between:
 * what's pressed or announced meanwhile counts on that (`confirmSiteWide`).
 */
export async function removeComponent(
  session: ComponentSession,
  id: ComponentId,
  confirm?: (component: StoredComponent, reach: ComponentReach) => Promise<boolean>,
): Promise<boolean> {
  await session.sendHeldText();
  if (confirm !== undefined) {
    const asked = session.history.document.getState();
    const about = componentOf(asked, id);
    if (about === undefined || !(await confirm(about, componentReach(asked, about)))) return false;
  }
  const site = session.history.document.getState();
  const component = componentOf(site, id);
  if (component === undefined) return false;
  const without = mapSiteElements(site, (node) =>
    node.type === component.type ? undefined : node,
  );
  const ui = session.ui.getState();
  // Whether a selected element went, as the site holds it (one in a copy of a shared section is
  // the shared one's), from the site before and after: a copy goes with its shared section,
  // though nothing calls `change` for it.
  const before = elementIds(site);
  const after = elementIds(without);
  const went = (nodeId: string) => {
    const held = copySelection(site, ui.pageId, nodeId)?.node.props.id ?? nodeId;
    return before.has(held) && !after.has(held);
  };
  const selection = withSelected(
    ui,
    selectedIds(ui).filter((id) => !went(id)),
  );
  const name = shownComponentName(component.descriptor);
  const uses = usesOf(site, component.type);
  session.edit(
    "remove",
    uses === 0
      ? t("history.deletedComponent", { name })
      : plural("history.deletedComponentUsed", uses, { name }),
    (doc) => {
      restoreSite(doc, without);
      delete doc.components[id];
    },
    { selectionAfter: selection, apply: true },
  );
  return true;
}
