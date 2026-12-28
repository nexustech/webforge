import {
  isDraftPage,
  type NodeDoc,
  type Oklch,
  type PageEntry,
  pageElements,
  valuesWithLook,
} from "@webforge/model";
import { countedSections, textDownTo } from "@webforge/site-components/catalogue-data";
import { hardestBehind, isStriped, type SeenBehind, seenBehind } from "@webforge/themes";
import type { PlacedValue } from "./fields.js";
import type { CheckInput } from "./types.js";

/**
 * For a section, or what's in it, whether it's an even one that the theme stripes (#3026), in each of
 * its places: both for a shared section or a Blog's design that's an even one in some only. The Edit
 * panel asks it too, so the two measure a colour in the same places: a change to it lands on them all.
 * A draft page counts only for what no published page has, as Site Check leaves drafts out (#864).
 */
export function evenPlaces({
  site,
  catalogue,
}: Pick<CheckInput, "site" | "catalogue">): (
  section: NodeDoc | undefined,
) => readonly [boolean, ...boolean[]] {
  const placesOn = (pages: readonly PageEntry[]) => {
    const places = new Map<NodeDoc, Set<boolean>>();
    for (const { id } of pages) {
      for (const [at, section] of countedSections(pageElements(site, id), catalogue).entries()) {
        const even = places.get(section) ?? new Set();
        places.set(section, even.add(at % 2 === 1));
      }
    }
    return places;
  };
  const pages = isStriped(site.theme) ? Object.values(site.pages) : [];
  const published = placesOn(pages.filter((page) => !isDraftPage(site, page)));
  const drafts = placesOn(pages.filter((page) => isDraftPage(site, page)));
  return (section) => {
    const [first = false, ...others] =
      (section && (published.get(section) ?? drafts.get(section))) ?? [];
    return [first, ...others];
  };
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
  const evens = evenPlaces(input);
  return ({ ancestors, node }) => {
    const nodes = [...ancestors, node];
    const seen: SeenBehind[] = [];
    for (const even of evens(nodes[0])) {
      const { rest, palette } = textDownTo(nodes, { ...facts, even });
      const behind = seenBehind(theme, rest, palette);
      if (behind === undefined) return undefined;
      seen.push(behind);
    }
    const [first, ...others] = seen;
    if (first === undefined) return undefined;
    return {
      palette: first.palette,
      under: (color, opacity) => hardestBehind([first, ...others], color, opacity),
    };
  };
}
