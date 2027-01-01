/**
 * The Theme panel's area (2.3): what other areas use of it. Another area imports only from this file
 * (`pnpm deps`, B2); everything else here is the area's own.
 */

export { oneOffToOwn } from "./one-off-to-own.js";
export { THEME_PANEL_ID } from "./register-theme-panel.js";
// The review of an AI's component (#2170) is laid out as Theme Studio is.
export { PreviewStrip, StylingFrame } from "./StylingFrame.js";
// Reading a picture's colours, for the quick start's *From my logo* (3.11b) as Theme Studio does.
export { readPixels } from "./studio/image-pixels.js";
