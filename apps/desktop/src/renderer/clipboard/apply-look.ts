import { type DisabledReasonText, plural, reason, refusal, t } from "@webforge/i18n";
import {
  type CollectionId,
  elementsAt,
  findNode,
  isChildList,
  isSharedCopy,
  LOOK_FIELDS,
  type NodeDoc,
  type PageId,
  pageIdsOf,
  type SharedSectionId,
  type SiteDoc,
  sameJson,
  sharedSectionOf,
} from "@webforge/model";
import {
  APPEARANCE_FIELDS,
  type ComponentDef,
  type ComponentLibrary,
} from "@webforge/site-components";
import { disposers } from "../editor/disposers.js";
import type { EditorSession } from "../editor/editor-session.js";
import { type FieldTarget, fieldTarget, nearestHolder } from "../editor/field-target.js";
import { oneElementRefusal } from "../editor/selection.js";
import { inDesign, type SharedRegion, shownLayout } from "../editor/shared-layout.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { availability, type CommandRegistry, untilFirstUpdate } from "../shell/commands.js";
import type { SiteWideConfirm } from "../shell/confirm-site-wide.js";
import { copiedValues, usableFields } from "./usable-fields.js";

/** The option group every section and element has (2.22): its fields are the look. */
export const APPEARANCE_GROUP_ID = APPEARANCE_FIELDS.lookShadow.optionGroup.id;

/** How far *Apply look to every…* reaches (2.27, ST-4): the page shown, or the whole site. */
export type LookScope = "page" | "site";

/** What the look commands need of the editor session. */
export type LookSession = Pick<EditorSession, "history" | "ui" | "library" | "edit">;

/**
 * The fields of `component` a look holds (2.22, ST-1; CT-1): its Appearance group's, with its hover
 * row, and *Style this ‹component›…*'s deeper groups (3.13b), the look it can pass on. In the order
 * the component has them. None for a site's own component (ADR 0028), whose fields are its own
 * whatever they're called: if those are ever given Webforge's Appearance group, this is the line to
 * change.
 */
export function lookFieldsOf(component: ComponentDef): string[] {
  if (component.stored !== undefined) return [];
  return Object.keys(component.fields).filter((name) =>
    (LOOK_FIELDS as readonly string[]).includes(name),
  );
}

/**
 * Why *Style This…* and *Apply Look to All Like It* can't act on the selected element, while they
 * can't (#1801): Content mode locks the layout (M3); the shared Header or Footer has no look for
 * its kind, but a Style tab of its own; a part of one (its menu, a Footer column) is styled with
 * it; a child item on a page (a List item) is styled through what holds it (#1815). With nothing
 * selected, or several, it says so (#2187); none while it can act.
 */
export function ownLookRefusal(
  site: SiteDoc,
  library: ComponentLibrary,
  {
    pageId,
    nodeId,
    others = [],
  }: {
    readonly pageId: PageId;
    readonly nodeId: string | null;
    /** The rest of a selection of several: *Style This…* styles one (1.31). */
    readonly others?: readonly string[];
  },
  locked: boolean,
): DisabledReasonText | undefined {
  // Nothing selected, or several: Style This… styles one (#2187).
  const one = oneElementRefusal({ nodeId, others }, true);
  if (one !== undefined) return one;
  if (locked) return reason("shell.disabled.layoutLocked");
  const target = fieldTarget(site, library, pageId, nodeId);
  // One selected but found nowhere isn't on the page (#2251), as Notes and Help for This Element say.
  if (target === undefined) return reason("shell.disabled.notOnPage");
  if (lookFieldsOf(target.component).length > 0) return undefined;
  if (target.region !== undefined) {
    const region = t(`canvas.sharedRegion.${target.region}`);
    const key =
      target.parent === undefined ? "style.command.inShared" : "style.command.inSharedPart";
    return reason(key, { region });
  }
  // A child item (a List item, an FAQ's Question) is styled through what holds it. Only a child:
  // an element without a look is styled nowhere, and its holder's style isn't its own.
  const holder =
    target.component.place === "child"
      ? nearestHolder(library, target, (component) => lookFieldsOf(component).length > 0)
      : undefined;
  return holder === undefined
    ? reason("style.command.none")
    : reason("style.command.inParent", { parent: holder.label });
}

/**
 * Where an element is kept: a page's own content, the shared Header or Footer, a shared section, or
 * a Blog's design (#936).
 */
type Place =
  | { readonly kind: "page"; readonly pageId: PageId }
  | { readonly kind: "layout"; readonly region: SharedRegion }
  | { readonly kind: "shared"; readonly id: SharedSectionId; readonly name: string }
  | { readonly kind: "design"; readonly id: CollectionId; readonly name: string };

/** An element of the kind, where it is kept, and the pages that show it. */
type LookTarget = {
  readonly place: Place;
  readonly node: NodeDoc;
  /**
   * It, or a section or element it is in, is hidden in Layers (F-ED-12); in a shared section, also
   * when every copy of it is hidden.
   */
  readonly hidden: boolean;
  readonly pages: readonly PageId[];
};

/** What applying a look would change: the elements, how many are hidden, the pages they're on. */
export type LookChange = {
  /** The component's name ("Button"), for the labels. */
  readonly item: string;
  /** Whether it is a section, so the labels say "sections" rather than "elements". */
  readonly section: boolean;
  /** The look, by field name, as the source element has it. */
  readonly values: Readonly<Record<string, unknown>>;
  /** The other elements of the kind whose look differs, each once (a shared section's once). */
  readonly targets: readonly LookTarget[];
  /** How many of them are hidden in Layers: they change too, and the confirmation says so. */
  readonly hidden: number;
  /** The pages that show a change, the one shown included. */
  readonly pages: readonly PageId[];
  /** The page shown, which "on this page" means. */
  readonly pageId: PageId;
};

/** Every node of `type` in `nodes`, at any depth, with whether it or one it is in is hidden. */
function nodesOfType(
  nodes: readonly NodeDoc[],
  type: string,
  hiddenAbove = false,
): { readonly node: NodeDoc; readonly hidden: boolean }[] {
  return nodes.flatMap((node) => {
    const hidden = hiddenAbove || node.props.hidden === true;
    const inside = Object.values(node.props).flatMap((value) =>
      isChildList(value) ? nodesOfType(value, type, hidden) : [],
    );
    return node.type === type ? [{ node, hidden }, ...inside] : inside;
  });
}

const REGIONS: readonly SharedRegion[] = ["header", "footer"];

/**
 * Every element of `type` that `scope` reaches from page `pageId`, each where it is kept: the
 * page's own (each page's, for the site); the shared Header and Footer where shown; each shared
 * section with a copy there, once, whatever the number of copies (its copies follow it); and each
 * Blog's design with a post there, once (#936), on every post.
 */
function elementsOfType(
  site: SiteDoc,
  type: string,
  pageId: PageId,
  scope: LookScope,
): LookTarget[] {
  const pageIds = scope === "site" ? pageIdsOf(site.pages) : [pageId];
  const found: LookTarget[] = [];
  const sharedPages = new Map<SharedSectionId, PageId[]>();
  const layoutPages = new Map<SharedRegion, PageId[]>();
  const designs = new Set<CollectionId>();
  for (const id of pageIds) {
    const page = site.pages[id];
    if (page === undefined) continue;
    if (page.collection !== undefined) designs.add(page.collection);
    for (const { node, hidden } of nodesOfType(
      page.doc.content.filter((node) => !isSharedCopy(node)),
      type,
    )) {
      found.push({ place: { kind: "page", pageId: id }, node, hidden, pages: [id] });
    }
    for (const copy of page.doc.content.filter(isSharedCopy)) {
      const pages = sharedPages.get(copy.props.sharedSectionId) ?? [];
      if (!pages.includes(id)) pages.push(id);
      sharedPages.set(copy.props.sharedSectionId, pages);
    }
    const shown = shownLayout(site, id);
    for (const region of REGIONS) {
      if (shown[region].length === 0) continue;
      const pages = layoutPages.get(region) ?? [];
      pages.push(id);
      layoutPages.set(region, pages);
    }
  }
  // What is shared is changed once, and on every page that shows it, not only those in scope.
  for (const region of REGIONS) {
    if (!layoutPages.has(region)) continue;
    const pages = pageIdsOf(site.pages).filter((id) => shownLayout(site, id)[region].length > 0);
    for (const { node, hidden } of nodesOfType(site.layout[region], type)) {
      found.push({ place: { kind: "layout", region }, node, hidden, pages });
    }
  }
  for (const id of sharedPages.keys()) {
    const shared = sharedSectionOf(site.sharedSections, id);
    if (shared === undefined) continue;
    const copies = pageIdsOf(site.pages).flatMap((page) =>
      (site.pages[page]?.doc.content ?? [])
        .filter(isSharedCopy)
        .filter((copy) => copy.props.sharedSectionId === id)
        .map((copy) => ({ page, hidden: copy.props.hidden === true })),
    );
    const pages = [...new Set(copies.map((copy) => copy.page))];
    // Hidden wherever it is shown when every copy of it is hidden.
    const everyCopyHidden = copies.every((copy) => copy.hidden);
    for (const { node, hidden } of nodesOfType([shared.section], type, everyCopyHidden)) {
      found.push({ place: { kind: "shared", id, name: shared.name }, node, hidden, pages });
    }
  }
  for (const id of designs) {
    const collection = site.collections[id];
    if (collection === undefined) continue;
    const pages = pageIdsOf(site.pages).filter((page) => site.pages[page]?.collection === id);
    for (const { node, hidden } of nodesOfType(elementsAt(site, id), type)) {
      found.push({ place: { kind: "design", id, name: collection.name }, node, hidden, pages });
    }
  }
  return found;
}

/** Where `target`, the selected element, is kept. */
function placeOf(site: SiteDoc, target: FieldTarget, pageId: PageId): Place {
  if (target.region !== undefined) return { kind: "layout", region: target.region };
  if (target.design !== undefined) {
    const id = target.design.collection;
    return { kind: "design", id, name: site.collections[id]?.name ?? "" };
  }
  if (target.inCopy !== undefined) {
    return { kind: "shared", id: target.inCopy.shared.id, name: target.inCopy.shared.name };
  }
  return { kind: "page", pageId };
}

const samePlace = (a: Place, b: Place) =>
  (a.kind === "page" && b.kind === "page" && a.pageId === b.pageId) ||
  (a.kind === "layout" && b.kind === "layout" && a.region === b.region) ||
  (a.kind === "shared" && b.kind === "shared" && a.id === b.id) ||
  (a.kind === "design" && b.kind === "design" && a.id === b.id);

/**
 * What a field draws with: its value as stored, else its kind's look in the theme (3.12), else the
 * component's default.
 */
const drawnWith = (
  component: ComponentDef,
  look: Readonly<Record<string, unknown>> | undefined,
  value: unknown,
  name: string,
) => value ?? look?.[name] ?? component.defaults[name];

/**
 * What giving every other element of the selected one's kind its look would change, in `scope`
 * (2.27, ST-4): undefined when nothing with a look is selected. An element whose look is the same
 * already is left out, as is a field the element can't use with that look (as Paste Style leaves
 * it, 1.37).
 */
export function lookChange(session: LookSession, scope: LookScope): LookChange | undefined {
  const { pageId, nodeId } = session.ui.getState();
  return lookChangeIn(session.history.document.getState(), session.library, pageId, nodeId, scope);
}

/**
 * {@link lookChange} for element `nodeId` of page `pageId` of `site`: from what a component draws,
 * so a compiled component works it out again as they change (3.13a).
 */
export function lookChangeIn(
  site: SiteDoc,
  library: ComponentLibrary,
  pageId: PageId,
  nodeId: string | null,
  scope: LookScope,
): LookChange | undefined {
  const source = fieldTarget(site, library, pageId, nodeId);
  if (source === undefined) return undefined;
  const names = lookFieldsOf(source.component);
  if (names.length === 0) return undefined;
  const { component } = source;
  // As the source stores them: a field it leaves to its kind's look or its default is undefined,
  // so the targets are left to them too.
  const values = copiedValues(
    component,
    site.theme.looks,
    source.node,
    Object.fromEntries(names.map((name) => [name, source.node.props[name]])),
  );
  const from = placeOf(site, source, pageId);
  const targets = elementsOfType(site, source.node.type, pageId, scope).filter(
    ({ place, node }) =>
      !(samePlace(place, from) && node.props.id === source.node.props.id) &&
      changedFields(component, site.theme.looks, node, values).length > 0,
  );
  return {
    item: component.label,
    section: component.place === "section",
    values,
    targets,
    hidden: targets.filter((target) => target.hidden).length,
    pages: [...new Set(targets.flatMap((target) => target.pages))],
    pageId,
  };
}

/**
 * The fields of `values` that `node` draws otherwise, with the theme's `looks` for its kind (3.12),
 * or sets where the source leaves them unset, and can use once it has them.
 */
function changedFields(
  component: ComponentDef,
  looks: SiteDoc["theme"]["looks"],
  node: NodeDoc,
  values: Readonly<Record<string, unknown>>,
): string[] {
  const look = looks?.[node.type] as Readonly<Record<string, unknown>> | undefined;
  const usable = usableFields(component, looks, node, values);
  return Object.entries(values)
    .filter(
      ([name, value]) =>
        usable(name) &&
        // A field the source leaves to its kind's look or its default is taken off one that sets
        // it, even to what it draws anyway, so it follows later changes to the look too (3.12).
        ((value === undefined && node.props[name] !== undefined) ||
          !sameJson(
            drawnWith(component, look, node.props[name], name),
            drawnWith(component, look, value, name),
          )),
    )
    .map(([name]) => name);
}

/**
 * The undo label: "Applied the Button look to 12 others", and " in the design of “Blog”" when they
 * are all in a Blog's design (#936).
 */
function appliedLookLabel(site: SiteDoc, change: LookChange): string {
  const label = plural("history.appliedLook", change.targets.length, { item: change.item });
  const [first] = change.targets;
  const design = first?.place.kind === "design" ? first.place.id : undefined;
  const allThere = change.targets.every(
    ({ place }) => place.kind === "design" && place.id === design,
  );
  return design !== undefined && allThere ? inDesign(site, design, label) : label;
}

/** The nodes `place` keeps, in `site` (or a draft of it). */
function nodesAt(site: SiteDoc, place: Place): readonly NodeDoc[] {
  if (place.kind === "layout") return site.layout[place.region];
  if (place.kind === "page") return site.pages[place.pageId]?.doc.content ?? [];
  return elementsAt(site, place.id);
}

/**
 * Gives every element of `change` its look, as one undo step (D2): a shared section's elements
 * once, which every copy shows. A field the source leaves at *Theme's* is taken off, as Reset
 * takes it off. Nothing is recorded when there is nothing to change.
 */
export function applyLook(session: LookSession, change: LookChange): boolean {
  if (change.targets.length === 0) return false;
  const type = change.targets[0]?.node.type ?? "";
  const component = session.library.components[type];
  if (component === undefined) return false;
  const site = session.history.document.getState();
  const { looks } = site.theme;
  session.edit("props", appliedLookLabel(site, change), (draft) => {
    for (const { place, node } of change.targets) {
      const into = findNode(nodesAt(draft, place), (each) => each.props.id === node.props.id);
      if (into === undefined) continue;
      for (const name of changedFields(component, looks, node, change.values)) {
        const value = change.values[name];
        if (value === undefined) delete into.props[name];
        else into.props[name] = structuredClone(value);
      }
    }
  });
  return true;
}

/**
 * Why a change "on this page" reaches other pages: each shared part it changes that other pages
 * show too, once ("The Footer is on other pages too.").
 */
function sharedReach(change: LookChange): string[] {
  const said = new Set<string>();
  return change.targets.flatMap(({ place, pages }) => {
    if (place.kind === "page" || pages.every((page) => page === change.pageId)) return [];
    const key = place.kind === "layout" ? place.region : place.id;
    if (said.has(key)) return [];
    said.add(key);
    if (place.kind === "layout") {
      return [t("look.confirm.reach.region", { region: t(`canvas.sharedRegion.${place.region}`) })];
    }
    const { name } = place;
    return [
      place.kind === "design"
        ? t("look.confirm.reach.design", { name })
        : t("look.confirm.reach.shared", { name }),
    ];
  });
}

/**
 * The confirmation's text for `change`: how many elements change, how many are hidden, and on
 * this page, which shared parts take other pages with them.
 */
export function lookConfirmation(change: LookChange, scope: LookScope) {
  const changes = plural(
    change.section ? "look.confirm.sections" : "look.confirm.elements",
    change.targets.length,
    { item: change.item },
  );
  const hidden = change.hidden === 0 ? [] : [plural("look.confirm.hidden", change.hidden)];
  const reach = scope === "page" ? sharedReach(change) : [];
  return {
    action: t(`look.confirm.title.${scope}`, { item: change.item }),
    description: [changes, ...hidden, ...reach].join(" "),
    confirm: t("look.confirm.apply"),
    destructive: false,
    skippable: true,
    affectedPages: change.pages.length,
  };
}

/** The commands' ids, for the Edit menu, the element menu and the Appearance group's menu. */
export const LOOK_COMMANDS = {
  page: COMMAND_IDS.applyLookOnPage,
  site: COMMAND_IDS.applyLookOnSite,
} as const;

/**
 * Gives every other element of the selected one's kind its look, in `scope` (2.27, ST-4). A change
 * that reaches a page other than the one shown asks first, saying how many elements change (D7);
 * one on this page alone happens at once.
 * Either way it is one undo step. When every one has the look already, `notify` says so. Resolves
 * whether anything changed.
 */
export function applyLookToAll(
  session: LookSession,
  scope: LookScope,
  siteWide: Pick<SiteWideConfirm, "confirmSiteWide">,
  notify: (message: string) => void,
): Promise<boolean> {
  const change = lookChange(session, scope);
  if (change === undefined) return Promise.resolve(false);
  if (change.targets.length === 0) {
    notify(refusal(`look.same.${scope}`, { item: change.item }));
    return Promise.resolve(false);
  }
  const { pageId } = session.ui.getState();
  const elsewhere = change.pages.some((page) => page !== pageId);
  if (!elsewhere) return Promise.resolve(applyLook(session, change));
  const asked = session.history.document.getState();
  return siteWide.confirmSiteWide(lookConfirmation(change, scope)).then((confirmed) => {
    // Only on the site it asked about; commands are paused while it asks.
    if (!confirmed || session.history.document.getState() !== asked) return false;
    return applyLook(session, change);
  });
}

/** What Apply Look's commands take besides the registry and the session. */
type LookCommandsDeps = {
  /** Records the canvas's pending edits first. */
  readonly beforeAction: () => void;
  /** Asks before a look goes to every page (D7). */
  readonly siteWide: Pick<SiteWideConfirm, "confirmSiteWide">;
  /** Says when every one has the look already. */
  readonly notify: (message: string) => void;
};

/**
 * Registers *Apply Look to Every ‹kind› on This Page* and *… on the Site* (2.27, ST-4) in the Edit
 * menu and the command box, named for the selected element's kind. Off with nothing selected that
 * has a look, and in Content mode (M3), which has no Style tab. Returns a function that removes
 * them, and one that follows Content mode's lock.
 */
export function registerLookCommands(
  registry: CommandRegistry,
  session: LookSession,
  { beforeAction, siteWide, notify }: LookCommandsDeps,
): { readonly remove: () => void; readonly setLayoutLocked: (locked: boolean) => void } {
  let locked = false;
  // What the commands were last set for: found again only when the document, the page, the
  // selection or the lock has changed, not on every keystroke's change.
  let last: { site: unknown; pageId: unknown; nodeId: unknown; locked: boolean } | undefined;
  const update = () => {
    const site = session.history.document.getState();
    const { pageId, nodeId } = session.ui.getState();
    if (
      last?.site === site &&
      last.pageId === pageId &&
      last.nodeId === nodeId &&
      last.locked === locked
    ) {
      return;
    }
    last = { site, pageId, nodeId, locked };
    const target = fieldTarget(site, session.library, pageId, nodeId);
    // Named for a kind with a look only: the Header and Footer have none.
    const item =
      target !== undefined && lookFieldsOf(target.component).length > 0
        ? target.component.label
        : undefined;
    // None exactly when it can act: not locked, on a kind with a look.
    const off = ownLookRefusal(site, session.library, { pageId, nodeId }, locked);
    for (const scope of ["page", "site"] as const) {
      registry.update(LOOK_COMMANDS[scope], {
        ...availability(off),
        label:
          item === undefined
            ? t(`edit.applyLook.${scope}.any`)
            : t(`edit.applyLook.${scope}`, { item }),
      });
    }
  };
  const removers = disposers(
    ...(["page", "site"] as const).map((scope) =>
      registry.register({
        id: LOOK_COMMANDS[scope],
        label: t(`edit.applyLook.${scope}.any`),
        menu: "edit",
        ...untilFirstUpdate(),
        run: () => {
          if (locked) return;
          beforeAction();
          void applyLookToAll(session, scope, siteWide, notify);
        },
      }),
    ),
    session.ui.subscribe(update),
    session.history.document.subscribe(update),
  );
  update();
  return {
    remove: () => {
      removers.dispose();
    },
    setLayoutLocked: (next) => {
      locked = next;
      update();
    },
  };
}
