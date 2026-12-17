import type { NodeDoc } from "@webforge/model";
import { createContext, type ReactNode, useContext } from "react";

// What a section with items tells each of them, and the items it is placed with (#1997): every
// section family wrote its own context and its own starter list, the same way each time.

/** What a section tells each of its items: its layout, and its cards' hover effect's classes. */
export interface SectionItems<Layout extends string> {
  readonly layout: Layout;
  /** The hover effect's classes, from `hoverClasses`; empty for a section without one. */
  readonly hover: string;
}

/**
 * A section's items context (#1997): the provider its render wraps its items in, with its layout
 * and, when its cards have a hover effect, the effect's classes; and the hook each item reads them
 * with. An item drawn outside its section (a story of one) gets `fallback` and no hover effect.
 *
 * ```tsx
 * const [FeaturesItems, useFeaturesItems] = createItemsContext<FeaturesLayout>("cards");
 * // in the section's render
 * <FeaturesItems layout={values.variant} hover={hoverClasses(values)}><Items /></FeaturesItems>
 * // in an item's
 * const { layout, hover } = useFeaturesItems();
 * ```
 */
export function createItemsContext<Layout extends string>(fallback: Layout) {
  const Context = createContext<SectionItems<Layout>>({ layout: fallback, hover: "" });
  function ItemsLayout({
    layout,
    hover = "",
    children,
  }: {
    readonly layout: Layout;
    readonly hover?: string;
    readonly children: ReactNode;
  }) {
    return <Context value={{ layout, hover }}>{children}</Context>;
  }
  const useItems = (): SectionItems<Layout> => useContext(Context);
  return [ItemsLayout, useItems] as const;
}

/**
 * The items a section, or an element with items, is placed with (#1997): one `type` for each of
 * `props`, with the id `<idPrefix>-<n>`, counted from `first` (0 unless said). Placing it gives
 * each one an id of its own; these are the ids a stored site keeps until then, so a list's prefix
 * and count never change.
 */
export function starterItems(
  type: string,
  idPrefix: string,
  props: readonly Readonly<Record<string, unknown>>[],
  first = 0,
): readonly NodeDoc[] {
  return props.map((own, index) => ({
    type,
    props: { id: `${idPrefix}-${first + index}`, ...own },
  }));
}
