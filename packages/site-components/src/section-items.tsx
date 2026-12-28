import type { NodeDoc } from "@webforge/model";
import { createContext, type ReactNode, useContext, useState } from "react";

// What a section with items tells each of them, and the items it is placed with (#1997): every
// section family wrote its own context and its own starter list, the same way each time.

/** What a section tells each of its items: its layout, and its cards' hover effect's classes. */
type SectionItems<Layout extends string> = {
  readonly layout: Layout;
  /** The hover effect's classes, from `hoverClasses`; empty for a section without one. */
  readonly hover: string;
};

/**
 * A section's items context (#1997): the provider its render wraps its items in, with its layout
 * and, when its cards have a hover effect, the effect's classes; and the hook each item reads them
 * with. An item drawn outside its section (a story of one) gets `fallback` and no hover effect.
 *
 * ```tsx
 * const [FeaturesItems, useFeaturesItems] = createItemsContext<FeaturesLayout>("cards");
 * // in the section's render
 * <FeaturesItems layout={values.variant} hover={hoverClasses(values, "card")}><Items /></FeaturesItems>
 * // in an item's
 * const { layout, hover } = useFeaturesItems();
 * ```
 */
export function createItemsContext<Layout extends string>(fallback: Layout) {
  const [Items, useItems] = createFactsContext<SectionItems<Layout>>({
    layout: fallback,
    hover: "",
  });
  function ItemsLayout({
    layout,
    hover = "",
    children,
  }: {
    readonly layout: Layout;
    readonly hover?: string;
    readonly children: ReactNode;
  }) {
    return <Items facts={{ layout, hover }}>{children}</Items>;
  }
  return [ItemsLayout, useItems] as const;
}

/**
 * A context for what else a section tells its items, beyond its layout and hover (#1589): how
 * Pricing draws its plans' lists and its highlighted plan. The provider its render wraps its items in,
 * inside its items context's, and the hook each item reads the facts with; an item drawn outside its
 * section gets `fallback`. While each fact is the same the items get the same object, so the canvas's
 * memoised items don't all draw again each time the section does (React's compiler leaves this
 * package alone).
 */
export function createFactsContext<Facts extends Readonly<Record<string, string | boolean>>>(
  fallback: Facts,
) {
  const Context = createContext(fallback);
  function FactsProvider({
    facts,
    children,
  }: {
    readonly facts: Facts;
    readonly children: ReactNode;
  }) {
    const [kept, setKept] = useState(facts);
    const same = Object.keys(facts).every((name) => facts[name] === kept[name]);
    if (!same) setKept(facts);
    return <Context value={same ? kept : facts}>{children}</Context>;
  }
  const useFacts = (): Facts => useContext(Context);
  return [FactsProvider, useFacts] as const;
}

const FirstShown = createContext(false);

/**
 * Tells an item whether it's the first of its list that a visitor sees (#1542): its list's first
 * that is published. Only a kind that sets `asksIfFirst` is told, by what draws the list:
 * `render-static.tsx` for every page but the canvas, which goes by Puck's own order.
 */
export function FirstShownItem({
  first,
  children,
}: {
  readonly first: boolean;
  readonly children: ReactNode;
}) {
  return <FirstShown value={first}>{children}</FirstShown>;
}

/** Whether this item is the first shown of its list; not, for one drawn outside a list. */
export const useIsFirstShown = (): boolean => useContext(FirstShown);

/**
 * The items a section, or an element with items, is placed with, or shown with in a preview's
 * sample (#1997): one `type` for each of `props`, with the id `<idPrefix>-<n>`, counted from
 * `first` (0 unless said). Placing it gives each one an id of its own; these are the ids a stored
 * site keeps until then, so a list's prefix and count never change.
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
