import { keysOf, type NodeDoc, type Oklch, pageElements, valuesWithLook } from "@webforge/model";
import { countedSections, textDownTo } from "@webforge/site-components/catalogue-data";
import { contrastOn, isStriped, type SeenBehind, seenBehind } from "@webforge/themes";
import type { PlacedValue } from "./fields.js";
import type { CheckInput } from "./types.js";

/**
 * For each section on a page, whether it's an even one there, which the theme stripes (#3026): both
 * for a shared section or a Blog's design that's an even one on some pages only.
 */
function placesOf({ site, catalogue }: CheckInput): ReadonlyMap<NodeDoc, ReadonlySet<boolean>> {
  const places = new Map<NodeDoc, Set<boolean>>();
  for (const pageId of keysOf(site.pages)) {
    const elements = pageElements(site, pageId);
    for (const [at, section] of countedSections(elements, catalogue).entries()) {
      const even = places.get(section) ?? new Set();
      places.set(section, even.add(at % 2 === 1));
    }
  }
  return places;
}

/** What a placed value's text is on; see {@link behindIn}. */
type Behind = {
  readonly palette: SeenBehind["palette"];
  /** The one of its places' colours that `color` is hardest to read on. */
  readonly under: (color: Oklch, opacity?: number) => SeenBehind;
};

/**
 * For one check of a site: what the text of an element is drawn on, as `textDownTo` says and the
 * theme colours it (#670, #3026). None where a picture is behind it, whose colours can't be known.
 */
export function behindIn(
  input: CheckInput,
): (placed: Pick<PlacedValue, "ancestors" | "node">) => Behind | undefined {
  const { site, catalogue } = input;
  const { theme } = site;
  const facts = {
    componentOf: (type: string) => catalogue[type],
    valuesOf: (each: NodeDoc) => valuesWithLook(each.props, theme.looks?.[each.type]),
  };
  const places = isStriped(theme) ? placesOf(input) : undefined;
  return ({ ancestors, node }) => {
    const nodes = [...ancestors, node];
    const evens = places?.get(ancestors[0] ?? node) ?? [false];
    const seen: SeenBehind[] = [];
    for (const even of evens) {
      const { rest, palette } = textDownTo(nodes, { ...facts, even });
      const behind = seenBehind(theme, rest, palette);
      if (behind === undefined) return undefined;
      seen.push(behind);
    }
    const [first, ...others] = seen;
    if (first === undefined) return undefined;
    return {
      palette: first.palette,
      under: (color, opacity) =>
        others.reduce(
          (worst, each) =>
            contrastOn(each, color, opacity) < contrastOn(worst, color, opacity) ? each : worst,
          first,
        ),
    };
  };
}
