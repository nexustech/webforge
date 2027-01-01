import { oneLine, SITE_NAME_MAX } from "@webforge/model";

/**
 * A site's `name` as the app shows it outside the site's own settings (#3147): in the system's
 * boxes, the Recent list and its menu, and the file names offered. A site somebody was sent can have
 * any text as its name, so it's put on one line, without characters nobody can see, and cut to
 * `SITE_NAME_MAX`. `fallback` (`site.untitledName`) for one with nothing left to show.
 */
export const shownSiteName = (name: string, fallback: string): string =>
  oneLine(name, SITE_NAME_MAX) || fallback;
