import { createStore } from "zustand/vanilla";
import type { PostImports, pagesPanelActions, SitePanelDeps } from "../site/register-site-panel.js";
import { siteWideForTest } from "./fixtures.js";

/** *Import Posts…* for a test or a story (6.10b): the system's dialog cancelled, nothing said. */
export function postImportsForTest(): PostImports {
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
    ...deps,
  };
}

/**
 * What the Pages panel's actions take (#862, 6.10b), for a test: `siteWide`, a site never
 * published, and {@link postImportsForTest}.
 */
export function pagesPanelDepsForTest(
  siteWide: Parameters<typeof pagesPanelActions>[1]["siteWide"] = siteWideForTest(),
): Parameters<typeof pagesPanelActions>[1] {
  return { siteWide, published: () => false, imports: postImportsForTest() };
}
