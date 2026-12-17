import { createStore } from "zustand/vanilla";
import type { PagesPanelDeps, PostImports, SitePanelDeps } from "../site/register-site-panel.js";
import { askFirstForTest, siteWideForTest } from "./fixtures.js";

/** *Import Posts…* for a test or a story (6.10b): the system's dialog cancelled, nothing said. */
function postImportsForTest(): PostImports {
  return { chooseFiles: async () => ({ status: "cancelled" }), notify: () => undefined };
}

/**
 * What the Site panel is registered with (2.20), as the window gives it, for a test or a story
 * (#2011): {@link siteWideForTest}, a site never published, and {@link postImportsForTest}.
 * `deps` replaces any of them; none imports Vitest.
 */
export function sitePanelDepsForTest(deps: Partial<SitePanelDeps> = {}): SitePanelDeps {
  return {
    siteWide: siteWideForTest(),
    publishedYear: createStore<number | undefined>(() => undefined),
    imports: postImportsForTest(),
    askFirst: askFirstForTest(),
    ...deps,
  };
}

/**
 * What the Pages panel's actions take (#862, 6.10b), for a test: {@link siteWideForTest}, a site
 * never published, and {@link postImportsForTest}. `deps` replaces any of them.
 */
export function pagesPanelDepsForTest(deps: Partial<PagesPanelDeps> = {}): PagesPanelDeps {
  return {
    siteWide: siteWideForTest(),
    published: () => false,
    imports: postImportsForTest(),
    ...deps,
  };
}
