import type { Breakpoint, NodeDoc, ThemeTokens } from "@webforge/model";
import {
  type ColourUse,
  showsHovered,
  type TextByColour,
  type TextFacts,
  textsByColour,
} from "@webforge/site-components/catalogue-data";
import {
  AA_LARGE,
  AA_TEXT,
  contrastNeeded,
  contrastOn,
  drawnColor,
  hardestBehind,
  readableTextColour,
  resolveColorRef,
  resolveTextColour,
  type SeenBehind,
  seenBehind,
} from "@webforge/themes";

/** A text that's hard to read by a colour someone chose, and how far it falls short (#2980). */
export type HardToRead = Pick<TextByColour, "node" | "field" | "part"> & {
  /** {@link TextByColour.how}; `own` for the text's own colour, which its field measures (#2945). */
  readonly how: TextByColour["how"] | "own";
  /** The device it's hard to read on. */
  readonly device: Breakpoint;
  /** The colours it was measured in: the same on two devices, it's one fault (#3031). */
  readonly by: string;
  readonly ratio: number;
  readonly needed: number;
  /** An Icon that follows its Background, which needs 3:1 as a drawing does, and not text (#3009). */
  readonly graphic: boolean;
  /** Measured on the end of a gradient where it's hardest to read. */
  readonly gradient: boolean;
  /** A theme colour that reads on both ends of the gradient, as a colour ref, if one does. */
  readonly suggested?: string | undefined;
  /** For a colour of its own, that colour. */
  readonly ref?: string | undefined;
};

/** What a text's contrast was measured on, and what it came to; none where that can't be known. */
type Measured = { readonly behind: SeenBehind; readonly ratio: number } | undefined;

/** The contrast of `there`'s text on what's behind it, both as a screen draws them. */
function measure(
  theme: ThemeTokens,
  { palette, ...on }: Omit<TextByColour["there"], "by">,
): Measured {
  const behind = seenBehind(theme, on, palette);
  const shown = resolveTextColour(theme, on, palette);
  if (behind === undefined || shown === undefined) return undefined;
  // The theme chose the text's colour by those too.
  const colours = behind.colours.map(drawnColor);
  return { behind, ratio: contrastOn({ colours }, drawnColor(shown.color), shown.opacity) };
}

/**
 * Finds what {@link measure} does, each text on each ground measured once: for one check of a site,
 * whose sections often have the same Background.
 */
export function measuredOnce(theme: ThemeTokens): (there: TextByColour["there"]) => Measured {
  const known = new Map<string, Measured>();
  return ({ by: _by, ...there }) => {
    const key = JSON.stringify(there);
    if (known.has(key)) return known.get(key);
    const measured = measure(theme, there);
    known.set(key, measured);
    return measured;
  };
}

/**
 * The text of the last of `nodes`, which run from a section down to it, where it can't be read by a
 * Background, a gradient, a colour when hovered or a Text colour that someone chose (#2980): the
 * Edit panel warns under that colour's field, and Site Check has a row for it. On `device`, a computer
 * while not given. Nothing over a picture, whose colours can't be known. Give `measured` to find those
 * of many texts ({@link measuredOnce}).
 */
export function hardToRead(
  theme: ThemeTokens,
  nodes: readonly NodeDoc[],
  facts: TextFacts,
  measured = measuredOnce(theme),
  device: Breakpoint = "desktop",
): HardToRead[] {
  /** Whether the text can't be read at rest either, by a colour of its own behind it. */
  let atRest = false;
  // No text needs more than AA, whatever its size.
  const fallsShort = ({ there }: Pick<TextByColour, "there">) =>
    (measured(there)?.ratio ?? AA_TEXT) < AA_TEXT;
  return textsByColour(nodes, facts, fallsShort, device).flatMap((text) => {
    const { graphic, styles } = text.use;
    const needed = graphic ? AA_LARGE : contrastNeeded(theme, styles);
    const seen = measured(text.there);
    if (seen === undefined || seen.ratio >= needed) return [];
    // Its field already says that it can't be read where it was chosen: one row for one fault.
    const chosenOn = text.chosenOn && measured(text.chosenOn);
    if (chosenOn !== undefined && chosenOn.ratio < needed) return [];
    if (text.how === "behind") atRest = true;
    // Another colour for when it's hovered wouldn't help: what's over that is what decides.
    if (text.under === true && atRest) return [];
    const gradient = seen.behind.colours.length > 1;
    const { node, field, how, part, there } = text;
    // A text's colour is no help to a drawing's, which has words of its own.
    const suggested =
      gradient && !graphic ? readableTextColour(theme, seen.behind, needed) : undefined;
    const by = JSON.stringify(there);
    const where = { node, field, how, device, by, ...(part === undefined ? {} : { part }) };
    return [{ ...where, ratio: seen.ratio, needed, graphic, gradient, suggested }];
  });
}

/**
 * The same for a text, or a drawing, in a colour of its own (#670): `ref`, chosen by `field` of `node`, as
 * `device` shows it, `use` being what it colours. `places` is what's behind it there in each of its
 * places: it's measured where it's hardest to read.
 */
export function ownColourHard(
  theme: ThemeTokens,
  { node, field }: Pick<HardToRead, "node" | "field">,
  { graphic, styles }: ColourUse,
  ref: string,
  places: readonly [SeenBehind, ...SeenBehind[]],
  device: Breakpoint,
): HardToRead | undefined {
  const shown = resolveColorRef(theme, ref, "mark", places[0].palette);
  if (shown === undefined) return undefined;
  const behind = hardestBehind(places, shown.color, shown.opacity);
  const ratio = contrastOn(behind, shown.color, shown.opacity);
  const needed = graphic ? AA_LARGE : contrastNeeded(theme, styles);
  if (ratio >= needed) return undefined;
  const gradient = behind.colours.length > 1;
  const suggested = gradient ? readableTextColour(theme, behind, needed) : undefined;
  const by = JSON.stringify([ref, behind.colours]);
  const where = { node, field, how: "own", ref, device, by } as const;
  return { ...where, ratio, needed, graphic, gradient, suggested };
}

/**
 * What `find` has on each device (#3031): measured on a computer and on `others`, and a computer's again on
 * the rest, where all it reads is the same, but for a colour that a phone never shows.
 */
export function onEveryDevice(
  others: ReadonlySet<Breakpoint>,
  find: (device: Breakpoint) => readonly HardToRead[],
): HardToRead[] {
  const onComputers = find("desktop");
  const smaller = (["tablet", "mobile"] as const).flatMap((device) =>
    others.has(device)
      ? find(device)
      : onComputers.flatMap((each) =>
          each.how === "hovered" && !showsHovered(device) ? [] : [{ ...each, device }],
        ),
  );
  return [...onComputers, ...smaller];
}

/** The one of `found` that falls furthest short: a title needs less contrast than the text under it. */
const worst = (found: readonly HardToRead[]): HardToRead | undefined =>
  found.reduce<HardToRead | undefined>(
    (most, each) =>
      most === undefined || each.ratio / each.needed < most.ratio / most.needed ? each : most,
    undefined,
  );

/** `found` by the field whose colour each is by. */
function byField(found: Iterable<HardToRead>): (readonly [HardToRead, ...HardToRead[]])[] {
  const fields = new Map<string, [HardToRead, ...HardToRead[]]>();
  for (const each of found) {
    const key = `${each.node.props.id}/${each.field}`;
    const others = fields.get(key);
    if (others === undefined) fields.set(key, [each]);
    else others.push(each);
  }
  return [...fields.values()];
}

/** The devices a fault is on, where it isn't on all: what "On phones only." is said by (#3031). */
export type OnlyOn =
  | "phones"
  | "tablets"
  | "phonesAndTablets"
  | "computers"
  | "computersAndPhones"
  | "computersAndTablets";

/** The devices of `found`, as they're said; `undefined` for all of them, or none. */
function onlyOn(found: readonly HardToRead[]): OnlyOn | undefined {
  const [phones, tablets, computers] = (["mobile", "tablet", "desktop"] as const).map((device) =>
    found.some((each) => each.device === device),
  );
  if (computers) {
    if (phones) return tablets ? undefined : "computersAndPhones";
    return tablets ? "computersAndTablets" : "computers";
  }
  if (phones) return tablets ? "phonesAndTablets" : "phones";
  return tablets ? "tablets" : undefined;
}

/** The worst of a fault's texts, with the devices it's on where it has to say so. */
export type Said = HardToRead & { readonly only?: OnlyOn | undefined };

/** One of {@link rowsOf}'s, with every device its fault is on. */
export type Row = Said & { readonly devices: readonly Breakpoint[] };

/** The devices `found` are on, each once. */
const devicesOf = (found: readonly HardToRead[]) => [...new Set(found.map(({ device }) => device))];

/**
 * What Site Check says of `found`, the faults of one field or more ({@link onEveryDevice}'s, #3031): the worst for each field, however many texts have it, on a computer; and the worst on a
 * smaller device, where that isn't by the same colours as one on a computer.
 */
export function rowsOf(
  found: Iterable<HardToRead>,
): { readonly computer: Row | undefined; readonly small: Row | undefined }[] {
  return byField(found).map((faults) => {
    const computers = faults.filter(({ device }) => device === "desktop");
    const known = new Set(computers.map(({ by }) => by));
    const others = faults.filter(({ device, by }) => device !== "desktop" && !known.has(by));
    const [computer, small] = [worst(computers), worst(others)];
    const same = faults.filter(({ by }) => by === computer?.by);
    return {
      computer: computer && { ...computer, devices: devicesOf(same) },
      small: small && { ...small, only: onlyOn(others), devices: devicesOf(others) },
    };
  });
}

/**
 * What the Edit panel says of `found` under each field, by its name, with the site shown on `viewed`:
 * the worst there, or, where it can be read there, the worst on the others, and which those are.
 */
export function saidOn(viewed: Breakpoint, found: Iterable<HardToRead>): ReadonlyMap<string, Said> {
  return new Map(
    byField(found).map((faults): readonly [string, Said] => {
      const here = worst(faults.filter(({ device }) => device === viewed));
      const said = here ?? { ...(worst(faults) ?? faults[0]), only: onlyOn(faults) };
      return [faults[0].field, said];
    }),
  );
}
