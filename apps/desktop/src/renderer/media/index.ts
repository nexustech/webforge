/**
 * The Media area (1.16): what other areas use of it. Another area imports only from this file (`pnpm deps`, B2); everything else
 * here is the area's own.
 */

export type { ImagePickRequests } from "../editor/image-picks.js";
export { canvasImageResolver } from "./canvas-images.js";
export {
  addedSomeNotice,
  chooseAndImport,
  type PasteRead,
  type PasteSource,
  readWithNotice,
} from "./choose-media.js";
export { ImageField, imageFieldRenderer } from "./ImageField.js";
export { type Notify, tellImport } from "./import-media.js";
export { importNotices } from "./import-notices.js";
export { addMedia, putInMedia } from "./media-commands.js";
export { filesPlacedIn } from "./media-usage.js";
