import {
  isChildList,
  isResponsiveValue,
  itemFieldsOfKind,
  mapListItemValues,
  type NodeDoc,
  type SiteDoc,
  withElementLists,
} from "@webforge/model";
import type { ComponentLibrary } from "./component-def.js";
import { kindIn } from "./component-facts.js";
import { sanitizeStoredRichText } from "./rich-text-html.js";

/**
 * A rich text field's `value` cleaned: its markup, or each device's where a file sets it per device,
 * which no component's rich text is but a file can still say (C4); `value` itself when nothing
 * changed.
 */
function cleanRichText(value: unknown): unknown {
  if (typeof value === "string") return sanitizeStoredRichText(value);
  if (typeof value !== "object" || value === null || !isResponsiveValue(value)) return value;
  const devices: Record<string, unknown> = value.$responsive;
  const cleaned = Object.fromEntries(
    Object.entries(devices).map(([device, each]) => [
      device,
      typeof each === "string" ? sanitizeStoredRichText(each) : each,
    ]),
  );
  return Object.entries(cleaned).every(([device, each]) => each === devices[device])
    ? value
    : { $responsive: cleaned };
}

const RICH_TEXT: ReadonlySet<string> = new Set(["richtext"]);

/** `node` with its rich text cleaned, its slots' and its lists' items' too; itself when nothing changed. */
function cleanNode(node: NodeDoc, library: ComponentLibrary): NodeDoc {
  const fields = kindIn(library.components, node.type)?.fields ?? {};
  let changed = false;
  const props = Object.fromEntries(
    Object.entries(node.props).map(([name, value]) => {
      // A list of elements first, whatever the field's kind: a hand-made file may put one where
      // rich text goes, and the elements in it are cleaned as any are.
      const field = kindIn(fields, name);
      const cleaned = isChildList(value)
        ? withCleanRichText(value, library)
        : field === undefined
          ? value
          : field.kind === "richtext"
            ? cleanRichText(value)
            : mapListItemValues(value, itemFieldsOfKind(field, RICH_TEXT), (each) =>
                cleanRichText(each.value),
              );
      if (cleaned !== value) changed = true;
      return [name, cleaned];
    }),
  );
  return changed ? { type: node.type, props: props as NodeDoc["props"] } : node;
}

/**
 * `nodes` with their rich text cleaned as {@link sanitizeStoredRichText} does, in their slots too
 * (S23): rich text from a site file or the clipboard isn't trusted to be what the editor wrote,
 * as Puck draws some of it as it is. `nodes` itself, and each node, where nothing changed.
 */
export function withCleanRichText(
  nodes: readonly NodeDoc[],
  library: ComponentLibrary,
): readonly NodeDoc[] {
  const cleaned = nodes.map((node) => cleanNode(node, library));
  return cleaned.every((node, index) => node === nodes[index]) ? nodes : cleaned;
}

/**
 * `site` with the rich text of every element cleaned (S23), wherever an element is kept
 * (`withElementLists`): on its pages, in its Header and Footer, in its shared sections and in each
 * Blog's design (#2826). `site` itself, and each part, where nothing changed, so an opened file that
 * needs nothing cleaned is never written.
 */
export const siteWithCleanRichText = (site: SiteDoc, library: ComponentLibrary): SiteDoc =>
  withElementLists(
    site,
    ({ section }) => cleanNode(section, library),
    (nodes) => withCleanRichText(nodes, library),
  );
