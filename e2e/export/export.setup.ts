import { rmSync } from "node:fs";
import { test as setup } from "@playwright/test";
import { FIXTURE_SITES } from "./sites/index.js";

// Exports every fixture site once, for the browser projects to open from disk (X1, C8). Each site
// is a module of `sites/` (#1983): its folder and its build, which writes into it once it's empty.
for (const site of FIXTURE_SITES) {
  setup(site.title, async () => {
    rmSync(site.dir, { recursive: true, force: true });
    await site.build(site.dir);
  });
}
