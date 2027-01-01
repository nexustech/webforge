import type { EnginePatch } from "@webforge/engine";
import {
  clearEditedExamples,
  copyHolding,
  elementAt,
  exampleFields,
  isChildList,
  type NodeDoc,
  nodeIdInShared,
  type PageDoc,
  pageEntryOf,
  type SiteDoc,
} from "@webforge/model";

type Path = readonly (string | number)[];

/** Where the node with `id` sits in `page`, e.g. `["content", 2, "props", "content", 0]`. */
function nodePath(page: PageDoc, id: string): Path | undefined {
  const search = (list: readonly NodeDoc[], path: Path): Path | undefined => {
    for (const [index, node] of list.entries()) {
      if (node.props.id === id) {
        return [...path, index];
      }
      for (const [name, value] of Object.entries(node.props)) {
        if (isChildList(value)) {
          const found = search(value, [...path, index, "props", name]);
          if (found !== undefined) {
            return found;
          }
        }
      }
    }
    return undefined;
  };
  return search(page.content, ["content"]);
}

/**
 * Sets one field of the node `nodeId` in `draft`, an Immer draft of `page`, to what `next` makes of
 * the field's current value. The node is looked up in the plain `page`, so only the drafts along its
 * path are created: the Immer patches and the work stay as small as the edit, whatever the size of
 * the page (ADR 0007). Returns false if the node isn't in the page.
 *
 * Editing a text marked as an example clears its mark, in the same step (#1228, WN-3), unless
 * `keepsMarks`: the assistant's rewrite of one isn't the person's own words (#3122).
 */
export function updateField(
  draft: PageDoc,
  page: PageDoc,
  nodeId: string,
  field: string,
  next: (current: unknown) => unknown,
  { keepsMarks = false }: { readonly keepsMarks?: boolean } = {},
): boolean {
  const path = nodePath(page, nodeId);
  if (path === undefined) {
    return false;
  }
  let target: unknown = draft;
  for (const key of path) {
    target = (target as Record<string | number, unknown>)[key];
  }
  const { props } = target as NodeDoc;
  const before = props[field];
  const after = next(before);
  props[field] = after;
  if (!keepsMarks) clearEditedExamples(props, field, before, after);
  return true;
}

/**
 * Applies a single-field edit to `draft`, an Immer draft of `page` (see {@link updateField}).
 * Returns false if the node isn't in the page; the caller then records the edit some other way.
 */
export function applyPatch(
  draft: PageDoc,
  page: PageDoc,
  patch: EnginePatch,
  options?: Parameters<typeof updateField>[5],
): boolean {
  return updateField(draft, page, patch.nodeId, patch.field, () => patch.value, options);
}

/** A node a canvas edit reaches that has a mark on the edited field: where, and its value before. */
export type MarkedEdit = {
  readonly on: string;
  /** Its id there, which in a shared section isn't the canvas's. */
  readonly nodeId: string;
  readonly before: unknown;
};

/** Whether the node with `props` has a mark on `field`, or on one of its list's items. */
const markedOn = (props: NodeDoc["props"], field: string) =>
  exampleFields(props).some((key) => key === field || key.startsWith(`${field}.`));

/**
 * The node the canvas calls `nodeId` in `site`, and where it's kept: the page `first`, or what every
 * page shares. One shown in a linked copy is its shared section's, by its id there (#3120).
 */
export function placeOf(
  site: SiteDoc,
  first: string,
  nodeId: string,
): { readonly on: string; readonly node: NodeDoc } | undefined {
  const copy = copyHolding(pageEntryOf(site.pages, first)?.doc.content ?? [], nodeId);
  if (copy !== undefined) {
    const on = copy.props.sharedSectionId;
    const node = elementAt(site, on, nodeIdInShared(copy.props.id, nodeId));
    return node === undefined ? undefined : { on, node };
  }
  const places = [
    first,
    "header",
    "footer",
    ...Object.keys(site.sharedSections),
    ...Object.keys(site.collections),
  ];
  for (const on of places) {
    const node = elementAt(site, on, nodeId);
    if (node !== undefined) return { on, node };
  }
  return undefined;
}

/**
 * Where the node `nodeId` is kept, if its `field`, or an item of its list, is marked as an example
 * (#1228, WN-3), and the field's value before the edit: what a canvas edit of it clears the marks
 * of, in the same step. Looked for in `site` as it is, not in a draft, so editing a node with no
 * mark makes no drafts along the way (ADR 0007).
 */
export function markedPlaceOf(
  site: SiteDoc,
  first: string,
  nodeId: string,
  field: string,
): MarkedEdit | undefined {
  const place = placeOf(site, first, nodeId);
  return place !== undefined && markedOn(place.node.props, field)
    ? { on: place.on, nodeId: place.node.props.id, before: place.node.props[field] }
    : undefined;
}

/**
 * Clears the marks the edit of `field` on the node `marked` edited, once it's written in `draft`
 * (see {@link markedPlaceOf}): the field's own, or each list item's whose text changed. After the
 * write, which may have copied the canvas's tree, marks and all.
 */
export function clearEditedIn(draft: SiteDoc, marked: MarkedEdit, field: string): void {
  const node = elementAt(draft, marked.on, marked.nodeId);
  if (node !== undefined) clearEditedExamples(node.props, field, marked.before, node.props[field]);
}
