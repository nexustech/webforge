import type { NodeDoc, TextOn, ThemeTokens } from "@webforge/model";
import {
  type TextByColour,
  type TextFacts,
  textsByColour,
} from "@webforge/site-components/catalogue-data";
import {
  contrastNeeded,
  contrastOn,
  drawnColor,
  readableTextColour,
  resolveTextColour,
  seenBehind,
} from "@webforge/themes";

/** A text that's hard to read by a colour someone chose, and how far it falls short (#2980). */
export type HardToRead = Pick<TextByColour, "node" | "field" | "how"> & {
  readonly ratio: number;
  readonly needed: number;
  /** Measured on the end of a gradient where it's hardest to read. */
  readonly gradient: boolean;
  /** A theme colour that reads on both ends of the gradient, as a colour ref, if one does. */
  readonly suggested?: string | undefined;
};

/**
 * The text of the last of `nodes`, which run from a section down to it, where it can't be read by a
 * Background, a gradient, a colour when hovered or a Text colour that someone chose (#2980): the
 * Edit panel warns under that colour's field, and Site Check has a row for it. On a computer, where
 * most pages are read. Nothing over a picture, whose colours can't be known.
 */
export function hardToRead(
  theme: ThemeTokens,
  nodes: readonly NodeDoc[],
  facts: TextFacts,
): HardToRead[] {
  /** Whether the text can't be read at rest either, by a colour of its own behind it. */
  let atRest = false;
  return textsByColour(nodes, facts).flatMap((text) => {
    const needed = contrastNeeded(theme, text.use.styles);
    const measure = ({ palette, ...on }: TextOn & Pick<TextByColour["there"], "palette">) => {
      const behind = seenBehind(theme, on, palette);
      const shown = resolveTextColour(theme, on, palette);
      if (behind === undefined || shown === undefined) return undefined;
      // As a screen draws them, which the theme chose the text's colour by.
      const colours = behind.colours.map(drawnColor);
      return { behind, ratio: contrastOn({ colours }, drawnColor(shown.color), shown.opacity) };
    };
    const seen = measure(text.there);
    if (seen === undefined || seen.ratio >= needed) return [];
    // Its field already says that it can't be read where it was chosen: one row for one fault.
    const chosenOn = text.chosenOn && measure(text.chosenOn);
    if (chosenOn !== undefined && chosenOn.ratio < needed) return [];
    if (text.how === "behind") atRest = true;
    // Another colour for when it's hovered wouldn't help: what's over that is what decides.
    if (text.under === true && atRest) return [];
    const gradient = seen.behind.colours.length > 1;
    const { node, field, how } = text;
    const suggested = gradient ? readableTextColour(theme, seen.behind, needed) : undefined;
    return [{ node, field, how, ratio: seen.ratio, needed, gradient, suggested }];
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
