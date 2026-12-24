import { isChildList, isResponsiveValue, type NodeDoc, type SiteDoc } from "@webforge/model";
import type { ComponentLibrary } from "./component-def.js";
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

/** `node` with its rich text cleaned, slots included; `node` itself when nothing changed. */
function cleanNode(node: NodeDoc, library: ComponentLibrary): NodeDoc {
  const fields = library.components[node.type]?.fields ?? {};
  let changed = false;
  const props = Object.fromEntries(
    Object.entries(node.props).map(([name, value]) => {
      // A list of elements first, whatever the field's kind: a hand-made file may put one where
      // rich text goes, and the elements in it are cleaned as any are.
      const cleaned = isChildList(value)
        ? withCleanRichText(value, library)
        : fields[name]?.kind === "richtext"
          ? cleanRichText(value)
          : value;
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
export function withCleanRichText(nodes: NodeDoc[], library: ComponentLibrary): NodeDoc[] {
  const cleaned = nodes.map((node) => cleanNode(node, library));
  return cleaned.every((node, index) => node === nodes[index]) ? nodes : cleaned;
}

/**
 * `site` with the rich text of every element cleaned (S23), on its pages, in its Header and
 * Footer and in its shared sections: `site` itself, and each part, where nothing changed, so an
 * opened file that needs nothing cleaned is never written.
 */
export function siteWithCleanRichText(site: SiteDoc, library: ComponentLibrary): SiteDoc {
  const header = withCleanRichText(site.layout.header, library);
  const footer = withCleanRichText(site.layout.footer, library);
  let changed = header !== site.layout.header || footer !== site.layout.footer;
  const pages = Object.fromEntries(
    Object.entries(site.pages).map(([id, page]) => {
      const content = withCleanRichText(page.doc.content, library);
      if (content === page.doc.content) return [id, page];
      changed = true;
      return [id, { ...page, doc: { ...page.doc, content } }];
    }),
  ) as SiteDoc["pages"];
  const sharedSections = Object.fromEntries(
    Object.entries(site.sharedSections).map(([id, entry]) => {
      const section = cleanNode(entry.section, library);
      if (section === entry.section) return [id, entry];
      changed = true;
      return [id, { ...entry, section }];
    }),
  ) as SiteDoc["sharedSections"];
  return changed
    ? { ...site, layout: { ...site.layout, header, footer }, pages, sharedSections }
    : site;
}
