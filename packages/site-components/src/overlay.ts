/** How strongly the overlay covers a section's background image, weakest first (ST-5). */
export const OVERLAYS = ["0", "20", "40", "60", "80"] as const;

/**
 * The Hero's overlay before it had a choice (HH-3): Neutral at 70%, between Strong and Very strong.
 * Format 21 gives it to every Hero saved before, so it looks as it did; it isn't offered.
 */
export const KEPT_OVERLAY = "70";

export type Overlay = (typeof OVERLAYS)[number] | typeof KEPT_OVERLAY;
const DRAWN_OVERLAYS: readonly Overlay[] = [...OVERLAYS, KEPT_OVERLAY];

/** The overlay's colour: the theme's page colour (`base-100`) or its neutral one. */
export const OVERLAY_COLORS = ["base", "neutral"] as const;
export type OverlayColor = (typeof OVERLAY_COLORS)[number];

/**
 * A new section's overlay, and the one a value it doesn't know falls back to: strong, in the
 * page's colour. For a section given an image without the Edit panel (a document, an AI app's
 * command); the panel starts a first image's overlay at what the site's theme needs (ST-9).
 */
export const BACKGROUND_DEFAULTS = { overlay: "60", overlayColor: "base" } as const;

/** The overlay's strength and colour, the defaults for a value it doesn't know. */
export function overlayOf(values: {
  readonly overlay?: unknown;
  readonly overlayColor?: unknown;
}): { readonly opacity: Overlay; readonly color: OverlayColor } {
  return {
    opacity: DRAWN_OVERLAYS.find((each) => each === values.overlay) ?? BACKGROUND_DEFAULTS.overlay,
    color:
      OVERLAY_COLORS.find((each) => each === values.overlayColor) ??
      BACKGROUND_DEFAULTS.overlayColor,
  };
}
