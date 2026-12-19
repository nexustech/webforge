import { rmSync } from "node:fs";
import { test as setup } from "@playwright/test";
import { FIXTURE_SITES } from "./sites/index.js";

// Exports every fixture site once, for the browser projects to open from disk (X1, C8). Each site
// is a module of `sites/` (#1983): its folder, its build, and why it's skipped, if it is.
for (const site of FIXTURE_SITES) {
  setup(site.title, async () => {
    setup.skip(site.skip !== undefined, site.skip);
    if (site.timeoutMs !== undefined) setup.setTimeout(site.timeoutMs);
    // Its own folder, and any other site's its build writes: never another site's.
    for (const { dir } of [site, ...(site.alsoWrites ?? [])]) {
      rmSync(dir, { recursive: true, force: true });
    }
    await site.build();
  });
}
