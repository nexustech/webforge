import {
  type ElementPlace,
  isDraftPage,
  type NodeDoc,
  type Oklch,
  type PageEntry,
  pageElements,
  valuesWithLook,
} from "@webforge/model";
import {
  choosesColour,
  countedSections,
  textDownTo,
} from "@webforge/site-components/catalogue-data";
import { hardestBehind, isStriped, type SeenBehind, seenBehind } from "@webforge/themes";
import type { PlacedElement, PlacedValue } from "./fields.js";
import { type HardToRead, hardToRead, measuredOnce, worstOf } from "./hard-to-read.js";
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

/** What the functions here read of a site, worked out once for one check of it; see `textDownTo`. */
function factsOf(input: CheckInput) {
  const { site, catalogue } = input;
  const read = new Map<NodeDoc, NodeDoc["props"]>();
  return {
    known: { even: new WeakMap(), odd: new WeakMap() },
    evens: evenPlaces(input),
    componentOf: (type: string) => catalogue[type],
    // Asked again of an element for each one in it, so copied from the site once.
    valuesOf: (each: NodeDoc) => {
      const values = read.get(each) ?? {
        ...valuesWithLook(each.props, site.theme.looks?.[each.type]),
      };
      read.set(each, values);
      return values;
    },
  };
}
type Facts = ReturnType<typeof factsOf>;

/** A text that's hard to read, and what holds the element its colour was chosen on. */
type Hard = HardToRead & Pick<PlacedElement, "on">;

/** For one check of a site: what its texts are on, and which of them are hard to read there. */
export function textThereIn(input: CheckInput) {
  const facts = factsOf(input);
  return { behindOf: behindIn(input, facts), hard: hardToReadIn(input, facts) };
}

/**
 * Finds the text that's hard to read by a colour someone chose (#2980). Give `look` each element,
 * then `found` has the worst text for each colour.
 */
function hardToReadIn(
  { site: { theme }, catalogue }: CheckInput,
  { evens, ...facts }: Facts,
): {
  readonly look: (placed: PlacedElement) => void;
  readonly found: () => Hard[];
} {
  const found = new Map<ElementPlace, HardToRead[]>();
  const measured = measuredOnce(theme);
  /** The kinds whose look, or whose values as added, choose a colour a text can go by. */
  const types = new Set(
    Object.entries(catalogue).flatMap(([type, { defaults }]) =>
      choosesColour({ ...theme.looks?.[type] }) || choosesColour(defaults) ? [type] : [],
    ),
  );
  /** The elements that choose one, each found before those in it. */
  const chosen = new Set<NodeDoc>();
  return {
    look: ({ on, node, ancestors }) => {
      if (choosesColour(node.props) || types.has(node.type)) chosen.add(node);
      // Most sites have few, so it's asked before anything is worked out for a text.
      if (chosen.size === 0) return;
      if (!chosen.has(node) && !ancestors.some((each) => chosen.has(each))) return;
      for (const even of evens(ancestors[0] ?? node)) {
        const hard = hardToRead(theme, [...ancestors, node], { ...facts, even }, measured);
        if (hard.length > 0) found.set(on, [...(found.get(on) ?? []), ...hard]);
      }
    },
    found: () => [...found].flatMap(([on, hard]) => worstOf(hard).map((each) => ({ ...each, on }))),
  };
}

/** What a placed value's text is on; see {@link behindIn}. */
type Behind = {
  readonly palette: SeenBehind["palette"];
  /** The one of its places' colours that `color` is hardest to read on. */
  readonly under: (color: Oklch, opacity?: number) => SeenBehind;
};

/**
 * What the text of an element is drawn on, as `textDownTo` says and the theme colours it (#670,
 * #3026). None where a picture is behind it, whose colours can't be known.
 */
function behindIn(
  { site: { theme } }: CheckInput,
  { evens, ...facts }: Facts,
): (placed: Pick<PlacedValue, "ancestors" | "node">) => Behind | undefined {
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
