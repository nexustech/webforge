import { join } from "node:path";
import type { SiteSnapshot } from "@webforge/model";
import { EXPORTED_SITE_DIR } from "../exported-site.js";

/** A folder of exported pages that a spec opens (`openSite`, `siteUrl` in `export/test.ts`). */
export type SiteFolder = {
  /** Its folder, under {@link EXPORTED_SITE_DIR}. */
  readonly dir: string;
};

/**
 * A fixture site: where the setup exports it and how (#1983). Each is a module of `sites/`, listed
 * in `sites/index.ts`; `export.setup.ts` empties its folder and builds it, and the specs open its
 * pages from the folder.
 */
export type FixtureSite = SiteFolder & {
  /** The setup's title, as the run and `pnpm e2e-durations` name it. */
  readonly title: string;
  /**
   * The folders of other sites its build writes, each emptied before it as its own is: the
   * fixture's themed copy, exported in the same opening of the app.
   */
  readonly alsoWrites?: readonly SiteFolder[];
  /** Why it isn't built this run, if it isn't. */
  readonly skip?: string;
  /** The setup's own time limit, when the usual one is too short. */
  readonly timeoutMs?: number;
  /** Exports the site into its folder, which the setup has emptied. */
  build(): Promise<void>;
};

/** The folder of the fixture site named `name` (`blog`, `hero-height`), under the root. */
export function siteDir(name: string): string {
  return join(EXPORTED_SITE_DIR, name);
}

/**
 * Exports `snapshot` into `dir` through the export pipeline, without the app, and returns the pages'
 * paths (`exportSnapshot` in `template-export.ts`).
 *
 * Loaded only when a build runs: the specs import the site modules for their folders, and the
 * Firefox and WebKit job runs them in Playwright's container without the setup (`--no-deps`), where
 * nothing should load the pipeline's image encoding or what it brings with it (#1983).
 */
export async function exportThroughPipeline(
  snapshot: SiteSnapshot,
  dir: string,
): Promise<string[]> {
  const { exportSnapshot } = await import("../template-export.js");
  return exportSnapshot(snapshot, dir);
}
