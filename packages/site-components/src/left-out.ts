import type { NodeDoc } from "@webforge/model";
import { kindIn } from "./component-facts.js";

/**
 * Why a build leaves an element out: `unknown`, a component the site's list lacks, as from a newer
 * version (#2158), or `not-ready`, one of the site's own components, which only the canvas draws
 * until C5 (#2163).
 */
export type LeftOutReason = "unknown" | "not-ready";

/** The site's list of components by type: the editor's (`ComponentLibrary`), or the catalogue's data. */
type ComponentKinds = Readonly<Record<string, { readonly stored?: unknown }>>;

/**
 * Why a build leaves `node` out, drawn with the components `kinds`, or `undefined` for one it draws
 * (#2791). The one rule: a build and Site Check take these elements out of the site before they
 * read it (`snapshotWithout`, `siteWithout`), so neither counts what visitors never get. It's asked
 * of the element, not its type, as C5 leaves out only those with no drawing. An element set to
 * Don't publish is another matter: the person's own choice, which every reader passes over itself.
 */
export function leftOutBy(kinds: ComponentKinds, node: NodeDoc): LeftOutReason | undefined {
  const kind = kindIn(kinds, node.type);
  if (kind === undefined) return "unknown";
  return kind.stored === undefined ? undefined : "not-ready";
}
