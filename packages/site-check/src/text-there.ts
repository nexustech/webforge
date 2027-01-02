import {
  type Breakpoint,
  type ElementPlace,
  isDraftPage,
  type NodeDoc,
  type PageEntry,
  pageElements,
  type ThemeTokens,
  valuesWithLook,
} from "@webforge/model";
import {
  choosesColour,
  countedSections,
  otherDevices,
  textDownTo,
} from "@webforge/site-components/catalogue-data";
import { isStriped, type SeenBehind, seenBehind } from "@webforge/themes";
import type { PlacedElement } from "./fields.js";
import { type HardToRead, hardToRead, measuredOnce, onEveryDevice } from "./hard-to-read.js";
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

const onEachDevice = () => ({
  mobile: new WeakMap(),
  tablet: new WeakMap(),
  desktop: new WeakMap(),
});

/** Where `textDownTo` keeps what's in each item that holds others, for many texts of one site. */
export const knownPlaces = (): NonNullable<Parameters<typeof textDownTo>[1]["known"]> => ({
  even: onEachDevice(),
  odd: onEachDevice(),
});

/** What the functions here read of a site, worked out once for one check of it; see `textDownTo`. */
function factsOf(input: CheckInput) {
  const { site, catalogue } = input;
  const read = new Map<NodeDoc, NodeDoc["props"]>();
  return {
    known: knownPlaces(),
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

/** An element and those that hold it, outermost first. */
type Held = Pick<PlacedElement, "ancestors" | "node">;

/** The devices a text is measured on beside a computer: each where a colour round it is another. */
type DevicesAt = (held: Held) => ReadonlySet<Breakpoint>;

/** Finds {@link DevicesAt} (#3031): most sites have no colours for one device alone. */
function devicesIn({ componentOf, valuesOf }: Facts): DevicesAt {
  const known = new Map<NodeDoc, readonly Breakpoint[]>();
  const devicesOf = (node: NodeDoc) => {
    const devices =
      known.get(node) ?? otherDevices({ ...componentOf(node.type)?.defaults, ...valuesOf(node) });
    known.set(node, devices);
    return devices;
  };
  return ({ ancestors, node }) => {
    const others = new Set(devicesOf(node));
    for (const each of ancestors) for (const device of devicesOf(each)) others.add(device);
    return others;
  };
}

/** For one check of a site: what its texts are on, and which of them are hard to read there. */
export function textThereIn(input: CheckInput) {
  const facts = factsOf(input);
  const devicesAt = devicesIn(facts);
  return {
    devicesAt,
    behindOf: behindIn(input, facts),
    hard: hardToReadIn(input, facts, devicesAt),
  };
}

/**
 * Finds the text that's hard to read by a colour someone chose (#2980). Ask `reaches` of each element in
 * turn, those that hold it first, and give `look` the ones it says yes to: then `found` has those in each
 * place that holds elements.
 */
function hardToReadIn(
  { site: { theme }, catalogue }: CheckInput,
  { evens, ...facts }: Facts,
  devicesAt: DevicesAt,
): {
  readonly reaches: (held: Held) => boolean;
  readonly look: (placed: PlacedElement) => void;
  readonly found: ReadonlyMap<ElementPlace, readonly HardToRead[]>;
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
    reaches: ({ node, ancestors }) => {
      if (choosesColour(node.props) || types.has(node.type)) {
        chosen.add(node);
        return true;
      }
      // Most sites have few.
      return chosen.size > 0 && ancestors.some((each) => chosen.has(each));
    },
    look: ({ on, node, ancestors }) => {
      const nodes = [...ancestors, node];
      const there = found.get(on) ?? [];
      const others = devicesAt({ ancestors, node });
      for (const even of evens(nodes[0])) {
        there.push(
          ...onEveryDevice(others, (device) =>
            hardToRead(theme, nodes, { ...facts, even }, measured, device),
          ),
        );
      }
      if (there.length > 0) found.set(on, there);
    },
    found,
  };
}

/** What's behind a text in each of its places. */
type Behind = readonly [SeenBehind, ...SeenBehind[]];

/**
 * What the text of the last of `nodes` is drawn on on `device`, as `textDownTo` says and `theme` colours it
 * (#670, #3026), for each of `evens`. None where a picture is behind it, whose colours can't be known.
 */
export function placesBehind(
  theme: ThemeTokens,
  nodes: readonly NodeDoc[],
  facts: Parameters<typeof textDownTo>[1],
  [first, ...others]: readonly [boolean, ...boolean[]],
  device: Breakpoint,
): Behind | undefined {
  const behind = (even: boolean) => {
    const { rest, palette } = textDownTo(nodes, { ...facts, even }, device);
    return seenBehind(theme, rest, palette);
  };
  const one = behind(first);
  if (one === undefined) return undefined;
  const seen: [SeenBehind, ...SeenBehind[]] = [one];
  for (const even of others) {
    const each = behind(even);
    if (each === undefined) return undefined;
    seen.push(each);
  }
  return seen;
}

/** {@link placesBehind} for one check of a site. */
const behindIn =
  ({ site: { theme } }: CheckInput, { evens, ...facts }: Facts) =>
  ({ ancestors, node }: Held, device: Breakpoint): Behind | undefined => {
    const nodes = [...ancestors, node];
    return placesBehind(theme, nodes, facts, evens(nodes[0]), device);
  };
