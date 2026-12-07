/**
 * A picture of a site's page, as the Recent list (#1175) and Version History (4.6, #1561) show
 * one: the top of the page as a desktop shows it, as tall as a template's thumbnail (`pnpm
 * template-thumbnails`), saved as a JPEG this wide.
 */
export const SITE_PICTURE = {
  /** The page's width as it's drawn, in CSS pixels. */
  width: 1280,
  /** How much of its top is pictured, in CSS pixels. */
  height: 800,
  /** The saved picture's width, in pixels. */
  savedWidth: 480,
  /** The saved JPEG's quality, 0 to 100. */
  quality: 75,
} as const;
