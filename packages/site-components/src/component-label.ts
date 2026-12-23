import { t } from "@webforge/i18n";

/**
 * How the editor names a component of type `type` (Layers, the breadcrumbs, undo labels): its
 * label in `components`, the site's list or the catalogue made of it. A type the list lacks, as
 * from a newer version, is named in words, never by its type (#2158).
 */
export function componentLabel(
  components: Readonly<Record<string, { readonly label: string } | undefined>>,
  type: string,
): string {
  return (
    (Object.hasOwn(components, type) ? components[type]?.label : undefined) ??
    t("canvas.cantShow.name")
  );
}
