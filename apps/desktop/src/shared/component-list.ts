import type { SiteDoc, SiteSnapshot } from "@webforge/model";
import { type ComponentLibrary, siteLibrary } from "@webforge/site-components";

/**
 * A site's list of components (#2158), in the editor and in the worker that builds it: Webforge's
 * own, whatever the site. C1 (#2159) makes it read the site file's `components` part, the same list
 * while that part is unchanged.
 */
export const builtInComponents: (site: SiteDoc | SiteSnapshot) => ComponentLibrary = () =>
  siteLibrary;
