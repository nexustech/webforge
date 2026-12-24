import type { NodeDoc } from "@webforge/model";

/** The Header's type, in the site's layout (C5). */
export const HEADER = "Header";

/** Whether `node` is on the page: not hidden in Layers. */
export const isShown = (node: NodeDoc): boolean => node.props.hidden !== true;

/**
 * Where the site's Header is in a page's Header region, `header`, shown (not hidden), or -1 where
 * it shows none: the canvas, the export, the editor and the menu's section highlight find it here
 * (#1995).
 */
export function shownHeaderIn(header: readonly NodeDoc[]): number {
  return header.findIndex((node) => node.type === HEADER && isShown(node));
}
