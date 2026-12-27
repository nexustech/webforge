import { imageValueSchema } from "@webforge/model";
import { matchesWhen, type When } from "./component-facts.js";

/**
 * A picture a component draws behind its content (#670): its image field, and the layouts it's
 * behind the content in, every layout when none are named. A section's background image (2.26) is
 * one; so is a Hero's image in its background layout.
 */
export type PictureBehind = {
  readonly field: string;
  readonly variants?: readonly string[] | undefined;
  /**
   * The values it's drawn as a card with (#1588), the section's own ground showing all round it: a
   * Hero's image set in from the edges. The content is still on the picture, but a Header joined
   * to the section isn't ({@link picturePastEdges}).
   */
  readonly inset?: When | undefined;
};

/** What the functions here read of a component: its pictures behind, and its defaults. */
type Behind = {
  readonly pictureBehind?: readonly PictureBehind[] | undefined;
  readonly defaults?: Readonly<Record<string, unknown>> | undefined;
};

/**
 * Whether `component`, with `values`, draws a picture behind its content: one of its pictures
 * behind has an image placed, in a layout it's behind the content in. A picture's colours can't be
 * known, so the colour field and Site Check measure no contrast on it (#670). React-free, so Site
 * Check reads it from the catalogue as data as the editor does from the library.
 */
export function drawsPictureBehind(
  component: Behind,
  values: Readonly<Record<string, unknown>>,
): boolean {
  return behindIn(component, values).length > 0;
}

/**
 * Whether one of those pictures reaches the section's edges, so what's at its top is on it too: a
 * Header joined to the section (#1588). One set in from them is behind the content only.
 */
export function picturePastEdges(
  component: Behind,
  values: Readonly<Record<string, unknown>>,
): boolean {
  return behindIn(component, values).some(
    ({ inset }) => inset === undefined || !matchesWhen(inset, values, component.defaults),
  );
}

/** The pictures `component` draws behind its content with `values`. */
function behindIn(
  { pictureBehind, defaults }: Behind,
  values: Readonly<Record<string, unknown>>,
): readonly PictureBehind[] {
  if (pictureBehind === undefined) return [];
  const variant = values.variant ?? defaults?.variant;
  return pictureBehind.filter(
    ({ field, variants }) =>
      values[field] !== undefined &&
      (variants === undefined || (typeof variant === "string" && variants.includes(variant))) &&
      imageValueSchema.safeParse(values[field]).success,
  );
}

/**
 * Whether `component`, with `values`, covers its Background with a picture's ground (#2974): it
 * {@link drawsPictureBehind} its content, or has the layout for one, whose overlay is drawn without
 * a picture too (the Hero's *Image behind the text*). Its text is then the overlay's to colour.
 */
export function coversBackground(
  component: Behind,
  values: Readonly<Record<string, unknown>>,
): boolean {
  const variant = values.variant ?? component.defaults?.variant;
  return (
    drawsPictureBehind(component, values) ||
    (component.pictureBehind ?? []).some(
      ({ variants }) => typeof variant === "string" && variants?.includes(variant) === true,
    )
  );
}
