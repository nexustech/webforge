import type { NodeDoc, OwnDrawingProblem } from "@webforge/model";
import { kindIn } from "./component-facts.js";

/**
 * Why a build leaves an element out: `unknown`, a component the site's list lacks, as from a newer
 * version (#2158); or, for one of the site's own components (C5, #2163), why it has no drawing, or
 * `empty`, a drawing with nothing to see.
 */
export type LeftOutReason = "unknown" | OwnDrawingProblem | "empty";

/** A component whose list knows what the site's own drew: see {@link leftOutBy}. */
export type MayBeLeftOut = {
  /** Why an element of it with `props` is left out, or undefined for one that's drawn. */
  readonly leftOut?: (props: Readonly<Record<string, unknown>>) => LeftOutReason | undefined;
};

/** The site's list of components by type: the editor's (`ComponentLibrary`), or the catalogue's data. */
type ComponentKinds = Readonly<Record<string, MayBeLeftOut>>;

/**
 * Why a build leaves `node` out, drawn with the components `kinds`, or `undefined` for one it draws
 * (#2791). The one rule: a build and Site Check take these elements out of the site before they
 * read it (`snapshotWithout`, `siteWithout`), so neither counts what visitors never get. It's asked
 * of the element, not its type: one of the site's own components is left out only with values it has
 * no drawing for. A list made without drawings leaves none of those out: whether each can be drawn
 * isn't known. An element set to Don't publish is another matter: the person's own choice, which
 * every reader passes over itself.
 */
export function leftOutBy(kinds: ComponentKinds, node: NodeDoc): LeftOutReason | undefined {
  const kind = kindIn(kinds, node.type);
  return kind === undefined ? "unknown" : kind.leftOut?.(node.props);
}
