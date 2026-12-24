import { t } from "@webforge/i18n";
import {
  type ComponentId,
  eachNode,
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

/** The parts of an editor session these use. */
type ComponentSession = Pick<EditorSession, "history" | "ui" | "edit" | "sendHeldText">;

/** What a site's own component is made of, as whoever makes it writes it. */
export type ComponentDraft = Pick<StoredComponent, "source" | "descriptor" | "contract">;

/** The site's own component `id`, if it has it (never `constructor` and the like). */
const componentOf = (site: SiteDoc, id: ComponentId): StoredComponent | undefined =>
  Object.hasOwn(site.components, id) ? site.components[id] : undefined;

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

/**
 * `node` without the values of `names` that `fields` no longer has, or can't hold: what a changed
 * descriptor dropped, or whose kind changed. The element then shows that field's default.
 */
function withValuesFor(
  node: NodeDoc,
  names: readonly string[],
  fields: ReturnType<typeof storedDataOf>["fields"],
): NodeDoc {
  const props: Record<string, unknown> = { ...node.props };
  let dropped = false;
  for (const name of names) {
    if (!Object.hasOwn(props, name)) continue;
    const field = Object.hasOwn(fields, name) ? fields[name] : undefined;
    if (
      field !== undefined &&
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
 * descriptor can't hold, in the same step. Returns whether it changed: not for a component the site
 * lacks, or a change no file could hold.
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
  const parsed = storedComponentSchema.safeParse({ ...old, ...change });
  if (!parsed.success) return false;
  const next = parsed.data;
  const names = Object.keys(old.descriptor.fields);
  const { fields } = storedDataOf(next);
  const cleaned = mapSiteElements(site, (node) =>
    node.type === old.type ? withValuesFor(node, names, fields) : node,
  );
  session.edit("props", t("history.changedComponent", { name: next.descriptor.label }), (doc) => {
    restoreSite(doc, { ...cleaned, components: { ...site.components, [id]: next } });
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
 * sections and collections' designs), in one step ("Removed “Price card”") that Undo takes back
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
  const gone = new Set<string>();
  const without = mapSiteElements(site, (node) => {
    if (node.type !== component.type) return node;
    for (const { node: inside } of eachNode([node])) gone.add(inside.props.id);
    return undefined;
  });
  const { [id]: _removed, ...components } = site.components;
  const ui = session.ui.getState();
  const nodeId = ui.nodeId !== null && gone.has(ui.nodeId) ? null : ui.nodeId;
  session.edit(
    "remove",
    t("history.removedComponent", { name: component.descriptor.label }),
    (doc) => {
      restoreSite(doc, { ...without, components: components as SiteDoc["components"] });
    },
    { selectionAfter: { ...ui, nodeId }, apply: true },
  );
  return true;
}
