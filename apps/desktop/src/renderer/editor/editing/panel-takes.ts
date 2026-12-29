import { acceptsFieldValue, type FieldDef, isIconName } from "@webforge/site-components";

/**
 * Whether the panel may set `value` in `field`, an element's or a list item's, in place of `stored`,
 * the value the site has:
 * - what the field takes (#667), an icon only one of Lucide's, as its picker offers;
 * - none, which takes a picture, an icon or a link away;
 * - a rich text longer than a site takes, but shorter than `stored`: its editor allows that one to be
 *   shortened (`lengthLimit`, #2853).
 */
export function panelTakes(field: FieldDef, value: unknown, stored?: unknown): boolean {
  if (value === undefined && field.kind === "link") return true;
  if (acceptsFieldValue(field, value, { responsive: false })) {
    return field.kind !== "icon" || value === undefined || isIconName(value);
  }
  return (
    field.kind === "richtext" &&
    typeof value === "string" &&
    typeof stored === "string" &&
    value.length < stored.length
  );
}
