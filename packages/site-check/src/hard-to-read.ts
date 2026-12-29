import type { NodeDoc, ThemeTokens } from "@webforge/model";
import {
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
  readableTextColour,
  resolveTextColour,
  type SeenBehind,
  seenBehind,
} from "@webforge/themes";

/** A text that's hard to read by a colour someone chose, and how far it falls short (#2980). */
export type HardToRead = Pick<TextByColour, "node" | "field" | "how"> & {
  readonly ratio: number;
  readonly needed: number;
  /** An Icon that follows its Background, which needs 3:1 as a drawing does, and not text (#3009). */
  readonly graphic: boolean;
  /** Measured on the end of a gradient where it's hardest to read. */
  readonly gradient: boolean;
  /** A theme colour that reads on both ends of the gradient, as a colour ref, if one does. */
  readonly suggested?: string | undefined;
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
 * Edit panel warns under that colour's field, and Site Check has a row for it. On a computer, where
 * most pages are read. Nothing over a picture, whose colours can't be known. Give `measured` to find
 * those of many texts ({@link measuredOnce}).
 */
export function hardToRead(
  theme: ThemeTokens,
  nodes: readonly NodeDoc[],
  facts: TextFacts,
  measured = measuredOnce(theme),
): HardToRead[] {
  /** Whether the text can't be read at rest either, by a colour of its own behind it. */
  let atRest = false;
  // No text needs more than AA, whatever its size.
  const fallsShort = ({ there }: Pick<TextByColour, "there">) =>
    (measured(there)?.ratio ?? AA_TEXT) < AA_TEXT;
  return textsByColour(nodes, facts, fallsShort).flatMap((text) => {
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
    const { node, field, how } = text;
    // A text's colour is no help to a drawing's, which has words of its own.
    const suggested =
      gradient && !graphic ? readableTextColour(theme, seen.behind, needed) : undefined;
    return [{ node, field, how, ratio: seen.ratio, needed, graphic, gradient, suggested }];
  });
}

/** The worst of `found` for each field of each element: one fault, however many texts have it. */
export function worstOf(found: Iterable<HardToRead>): HardToRead[] {
  const worst = new Map<string, HardToRead>();
  for (const each of found) {
    const key = `${each.node.props.id}/${each.field}`;
    const other = worst.get(key);
    // By how far it falls short: a title needs less contrast than the text under it.
    if (other === undefined || each.ratio / each.needed < other.ratio / other.needed) {
      worst.set(key, each);
    }
  }
  return [...worst.values()];
}
