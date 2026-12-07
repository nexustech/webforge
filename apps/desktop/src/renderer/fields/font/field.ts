import type { FieldRenderer } from "@webforge/editor-ui";
import type { FontsApi } from "../../../shared/ipc/fonts.js";
import { fontFieldRenderer } from "./FontField.js";

/**
 * The Theme tab's font fields (2.3a, 2.3c): a font the computer has, bundled or downloaded, or one
 * of Fontsource's, downloaded once chosen, from the font picker.
 */
export const fontField = (fonts: () => FontsApi = noFonts): FieldRenderer<"font"> =>
  fontFieldRenderer(fonts);

/**
 * No fonts API, as in a story or a test: the field lists none of the computer's fonts and a
 * download fails, as `FontField` already handles. The app passes its own (`ctx.api.fonts`, #1973).
 */
function noFonts(): FontsApi {
  throw new Error("No fonts API: pass the preload API's fonts (ctx.api.fonts)");
}
