/**
 * The Add panel's area (1.13): what other areas use of it. Another area imports only from this file (`pnpm deps`, B2); everything else
 * here is the area's own.
 */
export { type AddTarget, addTarget, footerTargetFor, insertAt } from "./add-items.js";
export { createItemPreviews } from "./item-preview.js";
export { createPhoneEdge } from "./phone-edge.js";
export {
  DEFAULT_ITEM_CONTEXT,
  ownItemContexts,
  previewContext,
  sampleNode,
} from "./preview-samples.js";
export { removeOwnComponent } from "./remove-own-component.js";
export { showsAnything } from "./section-preview.js";
