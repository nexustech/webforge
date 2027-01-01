/** A preview's stylesheet, by one name whatever it holds (3.2). */
export const PREVIEW_STYLESHEET = "assets/css/site.css";

/** An export's, whose name has the `hash` of what it holds. */
export const exportStylesheet = (hash: string): string => `assets/css/site.${hash}.css`;

/** Whether `path` is the site's own stylesheet, a preview's or an export's. */
export const isSiteStylesheet = (path: string): boolean => path.startsWith("assets/css/site.");
