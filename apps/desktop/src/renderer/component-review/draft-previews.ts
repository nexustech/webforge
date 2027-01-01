import type { NodeDoc, OwnDrawing, StoredComponent } from "@webforge/model";
import type { RenderContext } from "@webforge/site-components";
import type { ReactNode } from "react";
import { componentDrawnAs } from "../../shared/component-list.js";
import { createItemPreviews, createPhoneEdge, sampleNode } from "../add/index.js";

/** What a drawn draft is shown with, as the Add panel's and *Style This…*'s previews are. */
export type DraftPreviewSource = Pick<
  Parameters<typeof createItemPreviews>[0],
  "theme" | "compileCss" | "subscribe"
> & {
  /** The site's own details and pictures, as its pages are drawn with. */
  readonly context: () => RenderContext;
};

/** A drawn draft's pictures, and whether it fits a phone. */
export type DraftPreviews = {
  readonly draw: (device: "desktop" | "mobile") => ReactNode;
  /** Measures it as wide as a phone, unseen; see `createPhoneEdge`. */
  readonly phoneEdge: (onMeasured: (isPast: boolean) => void) => ReactNode;
};

/**
 * The pictures of `component`, which drew `drawing` for `use` (its starting words without one):
 * cleaned, filled in and styled as any item's preview is, with a list that has it and its drawing.
 * The canvas's own drawings have no part in it: nobody has kept this code.
 */
export function createDraftPreviews(
  source: DraftPreviewSource,
  component: StoredComponent,
  drawing: OwnDrawing,
  use: NodeDoc | undefined,
): DraftPreviews {
  const list = componentDrawnAs(component, drawing);
  const node = use ?? sampleNode(list, component.type);
  const from = { ...source, library: () => list };
  const context = source.context();
  const previews = createItemPreviews(from, context);
  const phoneEdge = createPhoneEdge(from, context);
  return {
    draw: (device) => (node === undefined ? null : previews(node, device)),
    phoneEdge: (onMeasured) => (node === undefined ? null : phoneEdge(node, onMeasured)),
  };
}
