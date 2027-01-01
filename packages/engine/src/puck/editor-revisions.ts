import type { PageDoc } from "@webforge/model";
import type { ComponentLibrary } from "@webforge/site-components";
import { staleRichText } from "./stale-rich-text.js";
import { allNodes } from "./tree.js";

/** Which rich-text editors on the canvas to make again. */
export type EditorRevisions = {
  /** Per element, a number bumped to remount its rich-text editors (see `toPuckConfig`). */
  readonly counts: Map<string, number>;
  /** The elements whose text has been typed in since their editors were made (see `createTypedIn`). */
  readonly typedIn: Set<string>;
};

/** No editor made again, and none typed in. */
export const noRevisions = (): EditorRevisions => ({ counts: new Map(), typedIn: new Set() });

/**
 * Remounts the rich-text editors that a change of the page from `before` to `after` could leave
 * showing their old text (an Undo while typing, ADR 0004), by bumping their counts: of the elements
 * whose text it changes, the one with the focus (`focused`) and those typed in. Puck puts the new
 * text in any other's editor itself. Making another for each letter typed in the Edit panel fell
 * behind on a slow computer (#3183).
 *
 * An element typed in stays so until its editors are made again, whatever else changes meanwhile:
 * Puck may still be ignoring changes to it. What `after` no longer has is forgotten. Returns
 * `focused` if its editor is made again, so it gets the focus back.
 */
export function remountStale(
  { counts, typedIn }: EditorRevisions,
  library: ComponentLibrary,
  before: PageDoc,
  after: PageDoc,
  focused: string | null,
): string | null {
  let refocus: string | null = null;
  for (const id of staleRichText(library, before, after)) {
    if (id !== focused && !typedIn.has(id)) continue;
    counts.set(id, (counts.get(id) ?? 0) + 1);
    typedIn.delete(id);
    if (id === focused) refocus = id;
  }
  const ids = new Set(allNodes(after).map((node) => node.props.id));
  for (const known of [counts, typedIn]) {
    for (const id of known.keys()) {
      if (!ids.has(id)) known.delete(id);
    }
  }
  return refocus;
}
