/** A window size a site is drawn at: its name in a screenshot's file name, and its size. */
export type Device = { readonly name: string; readonly width: number; readonly height: number };

/** The canvas toolbar's Desktop (1.15). */
export const DESKTOP: Device = { name: "desktop", width: 1280, height: 800 };

/** The canvas toolbar's Mobile (1.15). */
export const MOBILE: Device = { name: "mobile", width: 375, height: 812 };

/**
 * Tablet's narrowest width (`TABLET_FROM` in @webforge/model), where a layout first leaves its
 * one-column Mobile form. A site component's story tagged `tablet` is checked there too: one whose
 * layout changes at that width (a Steps section's row, #1134).
 */
export const TABLET: Device = { name: "tablet", width: 768, height: 1024 };

/**
 * A full-HD screen (#2638), where content stops at its width and what spans the window doesn't.
 * Every template's pages are checked there, and each site component's story tagged `wide`: one
 * with something as wide as the window, or as tall. The editor's `wide-window` tag is another
 * thing: the window a large dialog's story is drawn in.
 */
export const WIDE: Device = { name: "wide", width: 1920, height: 1080 };
