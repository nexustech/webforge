import { hasBackground } from "./background.js";
import { hasOwnBackground } from "./background-values.js";
import type { ComponentDef } from "./component-def.js";
import { picturePastEdges } from "./picture-behind.js";

/** What a section sits on, from {@link sectionGroundOf}. */
export type SectionGround = {
  /** Its colours are the theme's reversed ones (2.4). */
  readonly inverse: boolean;
  /**
   * A picture is drawn behind it, to its edges: its background image, or a Hero's own (HH-3), but
   * not one set in from them, which its own ground shows round (#1588).
   */
  readonly picture: boolean;
  /** The theme colour its frame fills it with, if any. */
  readonly ground: string | undefined;
  /** It looks like the page behind it: none of the above, nor a background of the person's own. */
  readonly pageColoured: boolean;
};

/**
 * What a section of `def` with `values` (its defaults and its look in them) sits on: a joined
 * Header reads it (HH-1), and the end of a short page (#2809).
 */
export function sectionGroundOf(
  def: ComponentDef,
  values: Readonly<Record<string, unknown>>,
): SectionGround {
  const inverse = values.colors === "inverse";
  const ground = def.sectionGround?.(values);
  // A picture behind its content, as a Hero draws one, whatever colour its overlay is (HH-3).
  const picture = hasBackground(values) || picturePastEdges(def, values);
  const pageColoured =
    !inverse &&
    (ground === undefined || ground === "base-100") &&
    !picture &&
    !hasOwnBackground(values);
  return { inverse, picture, ground, pageColoured };
}
