import { t } from "@webforge/i18n/components";
import { hasLink } from "@webforge/model";
import { type LinkAttributes, linkAttributes } from "./bindings.js";
import type { FieldDef, RenderContext } from "./schema.js";

/**
 * A link on a picture (CP-9, #1541), written once for the Image and a Gallery's picture (#1531):
 * where a click on it goes, as a Button's link. Not in a Blog's design, where one link would be every
 * post's (product owner, 27 Nov 2026): the Edit panel hides it there, and the export leaves out one
 * that got there anyway (`withoutPictureLinks`, `@webforge/model`'s collections).
 */
export const PICTURE_LINK_FIELD = {
  kind: "link",
  label: t("field.pictureLink"),
  help: t("field.pictureLink.help"),
  group: "content",
  shownWhen: (_values, site) => site.inDesign !== true,
} as const satisfies FieldDef;

/**
 * The classes of a picture's link: as large as the picture, with a ring the keyboard's focus shows
 * outside it, round where the picture's corners are.
 */
function linkClasses(corners: string): string {
  return `block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current${corners === "" ? "" : ` ${corners}`}`;
}

/**
 * The `<a>`'s attributes for a picture's set link, as {@link linkAttributes} makes any link's, with
 * its focus ring's classes, `corners` those of the picture's corners, if it has any; `undefined` without a link, for the component's own fallback (the
 * picture itself, or its Open larger link).
 */
export function pictureLinkAttributes(
  value: unknown,
  context: RenderContext,
  corners: string,
): (LinkAttributes & { readonly className: string }) | undefined {
  if (!hasLink(value)) return undefined;
  return { ...linkAttributes(value, context), className: linkClasses(corners) };
}

/** Whether a picture opens larger when clicked: asked to, and with no link, which wins (#1541). */
export function opensLarger(values: {
  readonly enlarge?: unknown;
  readonly link?: unknown;
}): boolean {
  return values.enlarge === true && !hasLink(values.link);
}
