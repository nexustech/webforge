import { t } from "@webforge/i18n";
import {
  type ComponentId,
  eachElement,
  isKeyOf,
  mapSiteElements,
  type NodeDoc,
  newId,
  restoreSite,
  type SiteDoc,
  type StoredComponent,
  storedComponentSchema,
  storedComponentType,
} from "@webforge/model";
import { acceptsFieldValue, storedDataOf } from "@webforge/site-components";
import type { EditorSession } from "./editor-session.js";
import { copySelection } from "./shared-sections.js";

/**
 * A site's own components in the editor (C1, ADR 0028): adding, changing, keeping and removing one,
 * each one step Undo takes back, named by the component's own name. Nothing in the editor calls
 * them yet: C7 (#2165), C10, C11 (#2169) and C12 (#2170) do, each asking first where it should.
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

/** What a site's own component is made of, as whoever makes it writes it. */
export type ComponentDraft = Pick<StoredComponent, "source" | "descriptor" | "contract">;

/** The site's own component `id`, if it has it (never `constructor` and the like). */
const componentOf = (site: SiteDoc, id: ComponentId): StoredComponent | undefined =>
  isKeyOf(site.components, id) ? site.components[id] : undefined;

/**
 * Adds `draft` as one of the site's own components, not kept yet (C12), in one step ("Added “Price
 * card”"). Its id, and so its type, are new. Returns its id, or nothing for a draft no file could
 * hold.
 */
export async function addComponent(
  session: ComponentSession,
  draft: ComponentDraft,
): Promise<ComponentId | undefined> {
  await session.sendHeldText();
  const id = newId("component");
  const parsed = storedComponentSchema.safeParse({
    ...draft,
    id,
    type: storedComponentType(id),
    kept: false,
  });
  if (!parsed.success) return undefined;
  const component = parsed.data;
  session.edit(
    "insert",
    t("history.addedComponent", { name: component.descriptor.label }),
    (doc) => {
      doc.components[id] = component;
    },
  );
  return id;
}

/** A component's fields, as its list of components has them. */
type Fields = ReturnType<typeof storedDataOf>["fields"];

/**
 * `node` without the values of the fields in `before` that `after` no longer has, has as another
 * kind, or can't hold: what a changed descriptor dropped. A value of another kind goes even where
 * the new kind would take it: text that becomes rich text was never cleaned as rich text (S23).
 * The element then shows that field's default.
 */
function withValuesFor(node: NodeDoc, before: Fields, after: Fields): NodeDoc {
  const props: Record<string, unknown> = { ...node.props };
  let dropped = false;
  for (const [name, old] of Object.entries(before)) {
    if (!Object.hasOwn(props, name)) continue;
    const field = Object.hasOwn(after, name) ? after[name] : undefined;
    if (
      field !== undefined &&
      field.kind === old.kind &&
      acceptsFieldValue(field, props[name], { responsive: field.responsive === true })
    ) {
      continue;
    }
    delete props[name];
    dropped = true;
  }
  return dropped ? { ...node, props: props as NodeDoc["props"] } : node;
}

/**
 * Gives component `id` a new source and descriptor together (ADR 0028 point 4), in one step
 * ("Changed “Price card”"). Each use of it, anywhere in the site, loses the values the new
 * descriptor can't hold, in the same step. Its place stays: a section's uses are where sections
 * go, an element's where elements go, so a change of place is a new component. Returns whether it
 * changed: not for a component the site lacks, a change of place, or a change no file could hold.
 */
export async function changeComponent(
  session: ComponentSession,
  id: ComponentId,
  change: Pick<StoredComponent, "source" | "descriptor">,
): Promise<boolean> {
  await session.sendHeldText();
  const site = session.history.document.getState();
  const old = componentOf(site, id);
  if (old === undefined) return false;
  if (change.descriptor.place !== old.descriptor.place) return false;
  const parsed = storedComponentSchema.safeParse({ ...old, ...change });
  if (!parsed.success) return false;
  const next = parsed.data;
  const before = storedDataOf(old).fields;
  const after = storedDataOf(next).fields;
  const cleaned = mapSiteElements(site, (node) =>
    node.type === old.type ? withValuesFor(node, before, after) : node,
  );
  session.edit("props", t("history.changedComponent", { name: next.descriptor.label }), (doc) => {
    // The elements as a whole, the one component by itself: a step holds only what changed.
    restoreSite(doc, cleaned);
    doc.components[id] = next;
  });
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
  session.edit("props", t("history.keptComponent", { name: component.descriptor.label }), (doc) => {
    const entry = doc.components[id];
    if (entry !== undefined) entry.kept = true;
  });
  return true;
}

/**
 * Removes component `id` and every use of it, wherever it is (pages, the Header and Footer, shared
 * sections and collections' designs), in one step ("Deleted “Price card”") that Undo takes back
 * whole. Whoever calls it asks first, saying how many uses go. A selection that goes with it is
 * cleared. Returns whether the site had it.
 */
export async function removeComponent(
  session: ComponentSession,
  id: ComponentId,
): Promise<boolean> {
  await session.sendHeldText();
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
  const nodeId = ui.nodeId !== null && went(ui.nodeId) ? null : ui.nodeId;
  const others = (ui.others ?? []).filter((id) => !went(id));
  session.edit(
    "remove",
    t("history.deletedComponent", { name: component.descriptor.label }),
    (doc) => {
      restoreSite(doc, without);
      delete doc.components[id];
    },
    { selectionAfter: { ...ui, nodeId, others }, apply: true },
  );
  return true;
}
