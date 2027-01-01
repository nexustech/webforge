import { CARD_TURN_COLORS, type ColorRole, childListsOf, type NodeDoc } from "@webforge/model";
import { matchesWhen, type When } from "./component-facts.js";

/** What a child fills a box of its own with: a surface of the page, or what the theme gives a card. */
export const BOXES = ["base-100", "base-200", "card"] as const;
export type Box = (typeof BOXES)[number];

/**
 * A surface a component draws itself on, besides its Appearance's (#1641), by its own fields and
 * its parent's; the first that matches is what it draws:
 * - `none`: nothing, for a setting that takes away what a row after it says;
 * - `turns`: a card that takes the theme's colours in turn with the others of its row, as
 *   `cardColours` draws it;
 * - `flipped`: the other palette's page colour, a reversed card on the page and the page's in a
 *   Reversed section;
 * - `ground`: a theme colour its layout fills it with, in its own palette (#2935): a Call to
 *   action's dark banner, the second surface. A test compares each section's with what its frame
 *   draws (`sectionGround`), which only the components know;
 * - `box`: a surface of the page a child fills itself with through `useBox` (#3026), which gives the
 *   text in it the page's colour: one of the theme's surfaces, as a question has, or a `card`'s,
 *   which the theme's card style gives it (`wf-card`);
 * - `tint`: a see-through theme colour over one of the page's surfaces, and nothing on any other
 *   ground (a List's tag, #1574): see `takesTint`.
 *
 * With `when`, only while its own fields have those values; with `whenParent`, while its parent's
 * do. A field not set counts as its default.
 */
export type OwnSurface = {
  readonly draws:
    | "none"
    | "turns"
    | "flipped"
    | { readonly ground: ColorRole }
    | { readonly box: Box }
    | { readonly tint: string };
  readonly when?: When | undefined;
  readonly whenParent?: When | undefined;
};

/** What {@link ownSurfaceOf} says an element draws on: a colour of its palette, or the other's page. */
type DrawnSurface = Exclude<OwnSurface["draws"], "none" | "turns">;

type Values = Readonly<Record<string, unknown>>;

/** What {@link ownSurfaceOf} reads of a component, as data. */
type Surfaced = {
  readonly ownSurface?: readonly OwnSurface[] | undefined;
  readonly defaults?: Values | undefined;
};

/** The site's components by type, and an element's values, its kind's look in them. */
export type SurfaceFacts = {
  readonly componentOf: (type: string) => Surfaced | undefined;
  readonly valuesOf: (node: NodeDoc) => Values;
};

/** What `node`, held by `parent`, declares that it draws with their values, if anything. */
function declared(
  { componentOf, valuesOf }: SurfaceFacts,
  node: NodeDoc,
  parent: NodeDoc | undefined,
): OwnSurface["draws"] | undefined {
  const component = componentOf(node.type);
  // Most components declare none, so nothing more is read for them.
  if (component?.ownSurface === undefined) return undefined;
  return component.ownSurface.find(
    ({ when, whenParent }) =>
      matchesWhen(when, valuesOf(node), component.defaults) &&
      (whenParent === undefined ||
        (parent !== undefined &&
          matchesWhen(whenParent, valuesOf(parent), componentOf(parent.type)?.defaults))),
  )?.draws;
}

/**
 * What element `node`, held by `parent`, draws its content on by its component's `ownSurface`
 * (#1641), for `textDownTo`. A card that takes its turn is on the colour of its place in its
 * parent's list, among those that take one and a visitor sees: a card that isn't published, or is
 * drawn on its own (a featured plan), isn't counted, as the site's stylesheet counts
 * (`cardTurnRules`).
 */
export function ownSurfaceOf(
  facts: SurfaceFacts,
  node: NodeDoc,
  parent: NodeDoc | undefined,
): DrawnSurface | undefined {
  const draws = declared(facts, node, parent);
  if (draws === "none") return undefined;
  if (draws !== "turns") return draws;
  const lists = parent === undefined ? [] : childListsOf(parent);
  const row = lists.map(([, nodes]) => nodes).find((nodes) => nodes.includes(node)) ?? [];
  const before = row
    .slice(0, row.indexOf(node))
    .filter((each) => each.props.hidden !== true && declared(facts, each, parent) === "turns");
  const ground = CARD_TURN_COLORS[before.length % CARD_TURN_COLORS.length];
  return ground === undefined ? undefined : { ground };
}
