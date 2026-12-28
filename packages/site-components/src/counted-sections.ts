import type { NodeDoc } from "@webforge/model";
import { leftOutBy } from "./left-out.js";
import { isShown } from "./shown-header.js";

/**
 * The sections of a page's `content` that count for the theme's stripes, every second one on
 * another colour (2.13d), as the exported page has them: not one set to Don't publish, nor one a
 * build leaves out. Contact buttons on a page with no Footer do, though they're at the screen's
 * corner.
 */
export const countedSections = (
  content: readonly NodeDoc[],
  kinds: Parameters<typeof leftOutBy>[0],
): readonly NodeDoc[] =>
  content.filter((node) => isShown(node) && leftOutBy(kinds, node) === undefined);

/** Whether `section` is an even one of a page's `content` ({@link countedSections}). */
export const isEvenSection = (
  section: NodeDoc | undefined,
  content: readonly NodeDoc[],
  kinds: Parameters<typeof leftOutBy>[0],
): boolean => section !== undefined && countedSections(content, kinds).indexOf(section) % 2 === 1;
