import type { EditorLevel } from "@webforge/editor-ui";
import type { InsertPoint } from "@webforge/engine";
import { type DisabledReasonText, reason, t } from "@webforge/i18n";
import {
  copiedNodeId,
  copyHolding,
  findNode,
  isChildList,
  type NodeDoc,
  newId,
  newSharedCopy,
  nodesIn,
  pastedCopies,
  type SharedSectionId,
  type SiteDoc,
} from "@webforge/model";
import {
  ABOVE_THE_HEADER,
  BELOW_THE_FOOTER,
  type ComponentLibrary,
  componentIcon,
  footerIn,
  libraryFields,
  secondOfOne,
} from "@webforge/site-components";
import type { AddItem } from "../editor/add-item.js";
import { currentPage, type EditorSession } from "../editor/editor-session.js";
import { labelFor } from "../editor/labels.js";
import { markMadeUpWords } from "../editor/made-up-words.js";
import { regionHidden } from "../editor/shared-layout.js";
import { recordUsage } from "../usage.js";

/**
 * The Add panel's catalogue (F-ED-1) and where a click adds to the page: sections between
 * sections, elements inside sections. The Header, Footer and child-only components such as an
 * FAQ's questions are never offered (ADR 0005). The site's shared sections are offered too, each
 * placed as a linked copy (F-ED-23), and the site's own components, under *Made for your site*
 * (C7, #2165).
 */

/** The Add panel's tabs. */
export type AddTab = "sections" | "elements";

/** What joins a preset's component and its id in its item's `type`: "Button#booking". */
const PRESET_MARK = "#";

/** The `type` of an Add item for component `type`'s preset `id`: "Button#booking". */
export function presetKey(type: string, id: string): string {
  return `${type}${PRESET_MARK}${id}`;
}

/**
 * What an Add item's `type` places: its component, with its preset's values over its defaults if
 * it is a preset's ({@link presetKey}). `undefined` for a component or preset the library lacks.
 */
function placed(
  library: ComponentLibrary,
  key: string,
): { readonly type: string; readonly values: Readonly<Record<string, unknown>> } | undefined {
  const [type = key, id] = key.split(PRESET_MARK);
  const definition = library.components[type];
  if (definition === undefined) return undefined;
  if (id === undefined) return { type, values: {} };
  const preset = definition.presets?.find((each) => each.id === id);
  return preset === undefined ? undefined : { type, values: preset.values };
}

/**
 * The components `tab` offers, each followed by its presets. Elements in library order, by their
 * categories (Basic, Text, Media…). Sections in one list from A to Z, "All sections" (#523): most
 * categories held one section, a heading per item, so they group again only once there are enough
 * sections for groups to help; a search still finds a section by its category.
 */
export function addItems(library: ComponentLibrary, tab: AddTab): AddItem[] {
  const sections = tab === "sections";
  const place = sections ? "section" : "element";
  const components = Object.entries(library.components).filter(
    ([, def]) => (def.place ?? "element") === place && def.stored === undefined,
  );
  const own = ownItems(library, place);
  // Sections by name; each component's presets right after it, wherever it sorts.
  if (sections) components.sort(([, a], [, b]) => a.label.localeCompare(b.label));
  const webforges = components.flatMap(([type, def]): AddItem[] => {
    const category = sections ? t("add.allSections") : (def.category ?? "");
    const keywords = sections && def.category !== undefined ? { keywords: def.category } : {};
    const level = def.advancedOnly === true ? { advancedOnly: true as const } : {};
    return [
      {
        type,
        label: def.label,
        icon: componentIcon(library.components, type),
        category,
        ...keywords,
        ...level,
      },
      ...(def.presets ?? []).map((preset) => ({
        type: presetKey(type, preset.id),
        label: preset.label,
        icon: preset.icon,
        category,
        ...keywords,
        preset: true as const,
        ...level,
      })),
    ];
  });
  return [...own, ...webforges];
}

/**
 * The site's own components for `place`, by name, in a group of their own in both tabs (C7, #2165).
 * The category one's file gives is never a group, only words a search finds it by: whoever made it
 * can't put it among Webforge's.
 */
function ownItems(library: ComponentLibrary, place: "section" | "element"): AddItem[] {
  return Object.entries(library.components)
    .flatMap(([type, { stored, label, category, place: at }]): AddItem[] =>
      stored === undefined || at !== place
        ? []
        : [
            {
              type,
              label,
              icon: componentIcon(library.components, type),
              category: t("add.madeForSite"),
              ownComponent: stored.id,
              ...(category === undefined ? {} : { keywords: category }),
            },
          ],
    )
    .sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * `items` as the Add panel offers them in `level`: in Simple mode, none offered in Advanced mode
 * only (Custom Code, F-ED-11). One already on a page stays there in either mode.
 */
export function forLevel(items: readonly AddItem[], level: EditorLevel): AddItem[] {
  return level === "advanced" ? [...items] : items.filter((item) => item.advancedOnly !== true);
}

/** The site's shared sections, by name, as the Sections tab offers them first (F-ED-23). */
export function sharedSectionItems(site: SiteDoc, library: ComponentLibrary): AddItem[] {
  const category = t("add.sharedSections");
  return Object.values(site.sharedSections)
    .map((shared) => ({
      type: shared.id,
      label: shared.name,
      icon: componentIcon(library.components, shared.section.type),
      category,
      sharedSectionId: shared.id,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * `items` led by the person's `favourites`, then the ones they `recent`ly added (F-ED-26, UX-10),
 * each in a group of its own as well as in its own category. Keys of items `items` doesn't have
 * (a shared section deleted since, an element on the other tab) are left out.
 */
export function withFavourites(
  items: readonly AddItem[],
  favourites: readonly string[],
  recent: readonly string[],
): AddItem[] {
  const byType = new Map(items.map((item) => [item.type, item]));
  const group = (keys: readonly string[], category: string) =>
    keys.flatMap((key) => {
      const item = byType.get(key);
      return item === undefined ? [] : [{ ...item, category, repeat: true as const }];
    });
  return [...group(favourites, t("add.favourites")), ...group(recent, t("add.recent")), ...items];
}

/**
 * `items` matching what the person typed (in the name, the group or the keywords, ignoring case), grouped by
 * category in order of first appearance. While searching, an item is found once, in its own
 * group: not again among the favourites or recently used, unless only that group matches.
 */
export function groupItems(
  items: readonly AddItem[],
  query: string,
): { category: string; items: AddItem[] }[] {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const matches = (item: AddItem) => {
    const text = `${item.label} ${item.category} ${item.keywords ?? ""}`.toLocaleLowerCase();
    return words.every((word) => text.includes(word));
  };
  const foundInOwnGroup = new Set(
    words.length === 0
      ? []
      : items.filter((item) => !item.repeat && matches(item)).map((item) => item.type),
  );
  const groups = new Map<string, AddItem[]>();
  for (const item of items) {
    if (matches(item) && !(item.repeat && foundInOwnGroup.has(item.type))) {
      groups.set(item.category, [...(groups.get(item.category) ?? []), item]);
    }
  }
  return [...groups].map(([category, grouped]) => ({ category, items: grouped }));
}

/** Where a new element goes: a list on the page, by its parent and slot, and a position in it. */
export type AddTarget = {
  /** The element whose slot it goes in, or `null` for the page's top level. */
  readonly parentId: string | null;
  /** That element's slot field; `null` at the top level. */
  readonly slot: string | null;
  readonly index: number;
};

/** Whether `type` may go in the slot `slot` of `parent`, which is not yet full (a Columns' four). */
function accepts(library: ComponentLibrary, parent: NodeDoc, slot: string, type: string): boolean {
  const field = library.components[parent.type]?.fields[slot];
  return (
    field?.kind === "slot" &&
    (field.allow === undefined || field.allow.includes(type)) &&
    (field.max === undefined || childrenOf(parent, slot).length < field.max)
  );
}

/** The slot fields of `node` that take `type`, in field order. */
function slotsFor(library: ComponentLibrary, node: NodeDoc, type: string): string[] {
  return Object.keys(library.components[node.type]?.fields ?? {}).filter((slot) =>
    accepts(library, node, slot, type),
  );
}

/** The children of `node` in `slot`. */
const childrenOf = (node: NodeDoc, slot: string): readonly NodeDoc[] => nodesIn(node.props[slot]);

/** One step from the page's top level down to a node: the node, and where it sits. */
type Step = {
  readonly node: NodeDoc;
  readonly parent: NodeDoc | null;
  readonly slot: string | null;
};

/** The steps from the top level down to the node `id`, or `undefined` if it isn't on the page. */
function pathTo(
  nodes: readonly NodeDoc[],
  id: string,
  parent: NodeDoc | null = null,
  slot: string | null = null,
): Step[] | undefined {
  for (const node of nodes) {
    if (node.props.id === id) {
      return [{ node, parent, slot }];
    }
    for (const [name, value] of Object.entries(node.props)) {
      if (!isChildList(value)) continue;
      const below = pathTo(value, id, node, name);
      if (below !== undefined) return [{ node, parent, slot }, ...below];
    }
  }
  return undefined;
}

/** The page's own element `selectedId` stands for: a linked copy for any element it shows. */
const ownId = (content: readonly NodeDoc[], selectedId: string | null) =>
  selectedId === null ? null : (copyHolding(content, selectedId)?.props.id ?? selectedId);

/** Where a section goes: at the + button's `point`, else after the selection's section, else last. */
function sectionTarget(
  content: readonly NodeDoc[],
  selectedId: string | null,
  point?: InsertPoint,
): AddTarget {
  if (point !== undefined) {
    return { parentId: null, slot: null, index: Math.min(point.index, content.length) };
  }
  const id = ownId(content, selectedId);
  const top = id === null ? undefined : pathTo(content, id)?.[0]?.node;
  return {
    parentId: null,
    slot: null,
    index: top === undefined ? content.length : content.indexOf(top) + 1,
  };
}

/**
 * Why no element can be added to the shown page, once none can (#1012): it has no sections; or
 * none of them holds elements, the one holding the selection (`section`, its label) included.
 * Only a Section holds elements. The Add panel's hint and the command box's reason both say it
 * from this (#2037), so they can't tell one page apart two ways.
 */
type NoElement =
  | { readonly kind: "noSection" }
  | { readonly kind: "noHolder"; readonly section: string | undefined };

function whyNoElement(session: AddSession): NoElement {
  const content = currentPage(session)?.doc.content ?? [];
  if (content.length === 0) return { kind: "noSection" };
  const id = ownId(content, session.ui.getState().nodeId);
  const top = id === null ? undefined : pathTo(content, id)?.[0]?.node;
  const section = top === undefined ? undefined : session.library.components[top.type]?.label;
  return { kind: "noHolder", section };
}

/**
 * Why no element can be added to the shown page, in two forms from one look at it (#1012, #2187):
 * the Elements tab's hint, and the reason each element's Add is off, in the panel and the command
 * box (#2037), worded as the hint is but as "why: what to do", with no Sections tab to name.
 */
export function noElementWords(session: AddSession): {
  readonly hint: string;
  readonly reason: DisabledReasonText;
} {
  const why = whyNoElement(session);
  if (why.kind === "noSection") {
    return { hint: t("add.noSection"), reason: reason("add.reason.noSection") };
  }
  return {
    hint:
      why.section === undefined
        ? t("add.noHolder")
        : t("add.noHolder.selected", { section: why.section }),
    reason: reason("add.reason.noHolder"),
  };
}

/** The Elements tab's hint alone (#1012). */
export const noElementsHint = (session: AddSession): string => noElementWords(session).hint;

/** The reason alone, for the command box (#2037). */
export const noElementReason = (session: AddSession): DisabledReasonText =>
  noElementWords(session).reason;

/**
 * Why an item can't be added, in the Add panel and the command box alike (#1677, #2037, #2187):
 * an element, while none can go anywhere, says why none can (`noElement`); anything else doesn't
 * fit what's selected.
 */
export function addRefusal(
  element: boolean,
  someElementAddable: boolean,
  noElement: () => DisabledReasonText,
): DisabledReasonText {
  return element && !someElementAddable ? noElement() : reason("add.notHere");
}

/**
 * Where a click adds a component of `type` to a page with top-level `content`:
 * - a section goes at the + button's `point` if there is one, else after the section that holds
 *   the selection, else at the end of the page;
 * - an element goes into the selection if it takes it (at its end), else after the selection,
 *   else the same for the elements holding it, nearest first. Failing that, it goes at the end of
 *   the nearest section that takes it: before the selection's section first, then after; with
 *   nothing selected, the last one. `undefined` when nothing on the page takes it.
 * An element shown in a linked copy counts as the copy: nothing goes into a shared section from
 * here, so adding never changes other pages (F-ED-23).
 */
export function addTarget(
  library: ComponentLibrary,
  content: readonly NodeDoc[],
  type: string,
  selectedId: string | null,
  point?: InsertPoint,
): AddTarget | undefined {
  if ((library.components[type]?.place ?? "element") === "section") {
    return sectionTarget(content, selectedId, point);
  }
  const id = ownId(content, selectedId);
  const path = id === null ? undefined : pathTo(content, id);
  const along = alongPath(library, path ?? [], type);
  if (along !== undefined) return along;
  const top = path?.[0]?.node;
  const from = top === undefined ? content.length - 1 : content.indexOf(top);
  const nearest = [...content.slice(0, from + 1).reverse(), ...content.slice(from + 1)];
  for (const node of nearest) {
    const [inside] = slotsFor(library, node, type);
    if (inside !== undefined) {
      return { parentId: node.props.id, slot: inside, index: childrenOf(node, inside).length };
    }
  }
  return undefined;
}

/**
 * Where `type` goes near the end of `path`: into its last node if that takes it (at its end), else
 * after it, else the same for the nodes holding it, nearest first.
 */
function alongPath(
  library: ComponentLibrary,
  path: readonly Step[],
  type: string,
): AddTarget | undefined {
  for (const step of [...path].reverse()) {
    const [inside] = slotsFor(library, step.node, type);
    if (inside !== undefined) {
      return {
        parentId: step.node.props.id,
        slot: inside,
        index: childrenOf(step.node, inside).length,
      };
    }
    if (
      step.parent !== null &&
      step.slot !== null &&
      accepts(library, step.parent, step.slot, type)
    ) {
      return {
        parentId: step.parent.props.id,
        slot: step.slot,
        index: childrenOf(step.parent, step.slot).indexOf(step.node) + 1,
      };
    }
  }
  return undefined;
}

/**
 * The Footer holding `selectedId` (HF-4, 5.39), if the selection is the Footer or in it: adding
 * then goes into its columns. Not Contact buttons, which sit after it on their own.
 */
function footerHolding(site: SiteDoc, selectedId: string | null): NodeDoc | undefined {
  if (selectedId === null) return undefined;
  const footer = footerIn(site.layout.footer);
  return footer !== undefined && pathTo([footer], selectedId) !== undefined ? footer : undefined;
}

/**
 * Where a click adds `type` to the Footer whose element `selectedId` is (HF-4, 5.39): into the
 * selection or beside it, as on a page ({@link addTarget}), else at the end of its last column that
 * takes it. Contact details and a Newsletter signup go in a column too. `undefined` when no column
 * takes it: it then goes on the page.
 */
function footerTarget(
  library: ComponentLibrary,
  footer: NodeDoc,
  type: string,
  selectedId: string,
): AddTarget | undefined {
  const along = alongPath(library, pathTo([footer], selectedId) ?? [], type);
  if (along !== undefined) return along;
  for (const column of [...childrenOf(footer, "columns")].reverse()) {
    const [inside] = slotsFor(library, column, type);
    if (inside !== undefined) {
      return { parentId: column.props.id, slot: inside, index: childrenOf(column, inside).length };
    }
  }
  return undefined;
}

/**
 * Where `type` goes in the Footer's columns of `site` with `selectedId` selected (5.39), as the Add
 * panel and Paste put it (#1335): when the Footer, or an element in it, is selected, and a column
 * takes it, but not a second of what the Footer holds one of (its Menu links). `undefined`
 * otherwise: it goes on the page.
 */
export function footerTargetFor(
  library: ComponentLibrary,
  site: SiteDoc,
  selectedId: string | null,
  type: string,
): AddTarget | undefined {
  if (selectedId === null) return undefined;
  const footer = footerHolding(site, selectedId);
  if (footer === undefined) return undefined;
  const target = footerTarget(library, footer, type, selectedId);
  if (target === undefined || target.parentId === null) return target;
  const adding = { type, props: { id: "" } };
  return secondOfOne(libraryFields(library), [footer], target.parentId, adding) === undefined
    ? target
    : undefined;
}

/** Where a click adds `type` in the Footer's columns (5.39): never at a + button's `point`. */
function inFooter(session: AddSession, type: string, point?: InsertPoint): AddTarget | undefined {
  if (point !== undefined) return undefined;
  return footerTargetFor(
    session.library,
    session.history.document.getState(),
    session.ui.getState().nodeId,
    type,
  );
}

/**
 * Inserts `nodes` at `target` in a page's top-level `content` (an undo step's draft), as the Add
 * panel and Paste do. Nothing happens if the target's element is no longer there.
 */
export function insertAt(content: NodeDoc[], target: AddTarget, nodes: readonly NodeDoc[]): void {
  if (target.parentId === null || target.slot === null) {
    content.splice(target.index, 0, ...nodes);
    return;
  }
  const { parentId, slot } = target;
  const parent = findNode(content, (candidate) => candidate.props.id === parentId);
  if (parent === undefined) return;
  const list = parent.props[slot];
  if (Array.isArray(list)) {
    list.splice(target.index, 0, ...nodes);
  } else {
    parent.props[slot] = [...nodes];
  }
}

/** The parts of an editor session adding uses. */
export type AddSession = Pick<
  EditorSession,
  "history" | "ui" | "edit" | "library" | "select" | "madeUp" | "catalogue"
>;

/**
 * Where a click on `type` (a component's, or a preset's, {@link presetKey}) would add it on the
 * shown page, if anywhere.
 */
export function addTargetFor(
  session: AddSession,
  type: string,
  point?: InsertPoint,
): AddTarget | undefined {
  const component = placed(session.library, type)?.type;
  if (component === undefined) return undefined;
  // With the Footer or one of its elements selected, into its columns (5.39).
  const footer = inFooter(session, component, point);
  if (footer !== undefined) return footer;
  // What no column takes goes on the page, as with nothing selected there: Contact buttons, or a
  // section the Footer doesn't take.
  const selectedId = session.ui.getState().nodeId;
  const onPage =
    footerHolding(session.history.document.getState(), selectedId) === undefined
      ? selectedId
      : null;
  const content = currentPage(session)?.doc.content ?? [];
  return addTarget(session.library, content, component, onPage, point);
}

/**
 * Adds a new `key` (a component's type, or a preset's, {@link presetKey}), with its defaults and
 * a preset's values, to the shown page where {@link addTarget} puts it, as one "Added …" step that
 * selects it. Returns whether it was added.
 */
export function addComponent(session: AddSession, key: string, point?: InsertPoint): boolean {
  const added = placed(session.library, key);
  const type = added?.type ?? key;
  const definition = session.library.components[type];
  const page = currentPage(session)?.doc;
  const target = addTargetFor(session, key, point);
  if (
    added === undefined ||
    definition === undefined ||
    page === undefined ||
    target === undefined
  ) {
    return false;
  }
  const { pageId, viewport } = session.ui.getState();
  const site = session.history.document.getState();
  // Into the Footer's columns, on every page, when the selection is there (5.39).
  const toFooter = inFooter(session, type, point) !== undefined;
  // A click puts it above the Header (6.4), or after the Footer (6.16d), once, on every page; a
  // second click shows the one there. A page that hides that region shows none of it: there it
  // goes on the page, as a drop does.
  const region =
    point !== undefined
      ? undefined
      : ABOVE_THE_HEADER.has(type)
        ? "header"
        : BELOW_THE_FOOTER.has(type)
          ? "footer"
          : undefined;
  const toRegion = region !== undefined && !regionHidden(site, pageId, region) ? region : undefined;
  if (toRegion !== undefined) {
    const there = site.layout[toRegion].find((node) => node.type === type);
    if (there !== undefined) {
      session.select(there.props.id);
      return true;
    }
  }
  const id = newId("node");
  const label = labelFor(
    {
      kind: "insert",
      nodeId: id,
      componentType: type,
      field: null,
      page,
      selection: id,
      ...(toFooter ? { shared: true } : {}),
    },
    session.library,
  );
  session.edit(
    "insert",
    label,
    (draft) => {
      const content = toFooter
        ? draft.layout.footer
        : toRegion === undefined
          ? draft.pages[pageId]?.doc.content
          : draft.layout[toRegion];
      if (content === undefined) return;
      // Every element in its defaults (a Columns' columns) gets an id of its own too.
      const ids = [id];
      const [node] = pastedCopies(
        [{ type, props: { ...definition.defaults, ...added.values, id } } as NodeDoc],
        new Set(),
        () => ids.shift() ?? newId("node"),
      );
      if (node === undefined) return;
      markMadeUpWords(session, node);
      if (toRegion === "header") content.unshift(node);
      else if (toRegion === "footer") content.push(node);
      else insertAt(content, target, [node]);
    },
    { selectionAfter: { pageId, viewport, nodeId: id }, apply: true },
  );
  // Counted in the usage summary by its type (5.40): "Hero", never what's in it, nor which of the
  // site's own it is.
  recordUsage({ kind: "added", type: definition.stored === undefined ? type : "custom" });
  return true;
}

/**
 * The Add panel's *Suggested* group (SP-12): the types the selected element's slots name as theirs
 * (a List's items, a Columns' columns, an FAQ's questions), and, for such an item, the types its
 * parent's slot names, so another can go beside it. A slot that takes any element suggests
 * nothing: everything fits there. Full slots (a Columns' four) suggest nothing either, nor does
 * anything in a linked copy, which adding never changes (F-ED-23).
 */
export function suggestedTypes(
  library: ComponentLibrary,
  content: readonly NodeDoc[],
  selectedId: string | null,
): string[] {
  const id = ownId(content, selectedId);
  if (id === null || id !== selectedId) return [];
  const step = pathTo(content, id)?.at(-1);
  if (step === undefined) return [];
  const named = (node: NodeDoc, slots: readonly string[]) =>
    slots.flatMap((slot) => {
      const field = library.components[node.type]?.fields[slot];
      if (field?.kind !== "slot" || field.accepts !== undefined || field.allow === undefined) {
        return [];
      }
      return field.allow.filter((type) => accepts(library, node, slot, type));
    });
  const own = named(step.node, Object.keys(library.components[step.node.type]?.fields ?? {}));
  const beside = step.parent === null || step.slot === null ? [] : named(step.parent, [step.slot]);
  return [...new Set([...own, ...beside])].filter((type) => library.components[type] !== undefined);
}

/** The Suggested group's items for `types`, listed again under *Suggested* (SP-12). */
export function suggestedItems(library: ComponentLibrary, types: readonly string[]): AddItem[] {
  const category = t("add.suggested");
  return types.flatMap((type) => {
    const def = library.components[type];
    return def === undefined
      ? []
      : [
          {
            type,
            label: def.label,
            icon: componentIcon(library.components, type),
            category,
            repeat: true as const,
            suggested: true as const,
          },
        ];
  });
}

/**
 * Places a linked copy of shared section `id` on the shown page where a section would go (F-ED-23),
 * as one "Added a copy of “Opening hours”" step that selects it as the canvas shows it. Another
 * copy on the same page gets anchors of its own. Returns whether it was placed.
 */
export function addSharedCopy(
  session: AddSession,
  id: SharedSectionId,
  point?: InsertPoint,
): boolean {
  const site = session.history.document.getState();
  const shared = Object.hasOwn(site.sharedSections, id) ? site.sharedSections[id] : undefined;
  const page = currentPage(session)?.doc;
  if (shared === undefined || page === undefined) {
    return false;
  }
  const { pageId, viewport, nodeId: selected } = session.ui.getState();
  const target = sectionTarget(page.content, selected, point);
  const copy = newSharedCopy(page.content, id, site.sharedSections, site.layout);
  // The copy's section, by the copy's id for it, as the canvas selects it.
  const nodeId = copiedNodeId(copy.props.id, shared.section.props.id);
  session.edit(
    "insert",
    t("history.addedSharedCopy", { name: shared.name }),
    (draft) => {
      const content = draft.pages[pageId]?.doc.content;
      if (content !== undefined) insertAt(content, target, [copy]);
    },
    { selectionAfter: { pageId, viewport, nodeId }, apply: true },
  );
  // A shared section's copy, counted as one, never by its name (5.40).
  recordUsage({ kind: "added", type: "shared" });
  return true;
}
