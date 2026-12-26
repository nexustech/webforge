import { t } from "@webforge/i18n";
import { isSharedCopy, type NodeDoc, type SharedSectionsDoc } from "@webforge/model";
import { kindIn } from "./component-facts.js";

/** Components by type with their display names: the site's list, or the catalogue made of it. */
type Named = Readonly<Record<string, { readonly label: string } | undefined>>;

/**
 * How the editor names a component of type `type` (Layers, the breadcrumbs, undo labels): its
 * label in `components`, the site's list or the catalogue made of it. A type the list lacks, as
 * from a newer version, is named in words, never by its type (#2158).
 */
export function componentLabel(components: Named, type: string): string {
  return kindIn(components, type)?.label ?? t("canvas.cantShow.name");
}

/** The icon of a site's own component, whichever it is. */
const OWN_COMPONENT_ICON = "puzzle";

/** The icon of a kind the list lacks, as from a newer version: a box with nothing sure in it. */
const UNKNOWN_ICON = "square-dashed";

/**
 * The Lucide icon, by name, the editor knows a component of type `type` by (Add, Layers; #1753):
 * its own in `components`. Every one of a site's own components has the same, as a component file
 * names no icon (ADR 0028), and a type the list lacks has one that says so, as
 * {@link componentLabel} does in words.
 */
export function componentIcon(
  components: Readonly<
    Record<string, { readonly icon?: string | undefined; readonly stored?: unknown } | undefined>
  >,
  type: string,
): string {
  const kind = kindIn(components, type);
  return kind?.stored === undefined ? (kind?.icon ?? UNKNOWN_ICON) : OWN_COMPONENT_ICON;
}

/**
 * `label`, from {@link componentLabel}, as a sentence names it (D2, T5): "Deleted item that can’t
 * be shown", in lower case, where a component's own label, a name, stays as it is ("Deleted
 * Heading").
 */
function labelInSentence(label: string): string {
  return label === t("canvas.cantShow.name") ? t("canvas.cantShow.inSentence") : label;
}

/** The shared section a linked copy shows (F-ED-23), if the site has it. */
function sharedOf(node: NodeDoc, shared: SharedSectionsDoc) {
  if (!isSharedCopy(node)) return undefined;
  const id = node.props.sharedSectionId;
  return Object.hasOwn(shared, id) ? shared[id] : undefined;
}

/**
 * The name the person gave an element: its Layers name, else for a linked copy its shared
 * section's name (F-ED-23); none for an element they haven't named.
 */
export function givenItemName(node: NodeDoc, shared: SharedSectionsDoc = {}): string | undefined {
  const own = node.props.layerName?.trim();
  return own === undefined || own === "" ? sharedOf(node, shared)?.name : own;
}

/**
 * What an element is: its component's display name ("Heading"); a linked copy's, its shared
 * section's, as a copy is never a component of the list (#2158).
 */
export function itemKind(components: Named, node: NodeDoc, shared: SharedSectionsDoc = {}): string {
  const shown = sharedOf(node, shared)?.section ?? node;
  return componentLabel(components, shown.type);
}

/** What lists call an element (D2): the name the person gave it, else what it is ("Heading"). */
export const itemName = (
  components: Named,
  node: NodeDoc,
  shared: SharedSectionsDoc = {},
): string => givenItemName(node, shared) ?? itemKind(components, node, shared);

/**
 * `kind`, or a `name` the person gave in quotes, as undo labels name an element: "“Opening times”".
 * Where it `starts` the sentence, a kind keeps its capital: "Item that can’t be shown is already
 * first" (T5).
 */
export const quotedName = (kind: string, name: string | undefined, starts = false): string =>
  name !== undefined ? t("history.namedItem", { name }) : starts ? kind : labelInSentence(kind);

/** How undo labels and messages name an element (D2): "“Opening times”", else "Heading". */
export function itemInSentence(
  components: Named,
  node: NodeDoc,
  shared: SharedSectionsDoc = {},
): string {
  return quotedName(itemKind(components, node, shared), givenItemName(node, shared));
}
