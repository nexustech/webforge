import { plural, t } from "@webforge/i18n";
import {
  type ComponentDraft,
  type ComponentId,
  eachElement,
  mapSiteElements,
  restoreSite,
  type SiteDoc,
  type StoredComponent,
} from "@webforge/model";
import { shownComponentName } from "@webforge/site-components";
import {
  addedComponent,
  type ComponentReach,
  changedComponent,
  componentOf,
  componentReach,
  usesOf,
} from "@webforge/site-components/catalogue-data";
import type { EditorSession } from "./editor-session.js";
import { selectedIds, withSelected } from "./selection.js";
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
  const added = addedComponent(draft, { kept });
  if (added === undefined) return undefined;
  const { component, recipe } = added;
  session.edit(
    "insert",
    label ?? t("history.addedComponent", { name: shownComponentName(component.descriptor) }),
    recipe,
    { announce },
  );
  return component.id;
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
  const changed = changedComponent(site, old, change, kept === undefined ? {} : { kept });
  if (changed === undefined) return false;
  // Nothing to change: no step (as keepComponent).
  if (changed === "unchanged") return true;
  session.edit(
    "props",
    label ??
      t("history.changedComponent", { name: shownComponentName(changed.component.descriptor) }),
    changed.recipe,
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
