import { siteLibrary } from "@webforge/site-components";
import type { ComponentListFor } from "./editor-session.js";

/**
 * A site's list of components in the app (#2158): Webforge's own, whatever the site. C1 (#2159)
 * makes it read the site file's `components` part, the same list while that part is unchanged.
 */
export const builtInComponents: ComponentListFor = () => siteLibrary;
