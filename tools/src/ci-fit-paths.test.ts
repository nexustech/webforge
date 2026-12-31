import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { pathsRule } from "./lib/ci-jobs.test-helper.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

describe("ci.yml's fit_paths: what has a pull request run every dialog-fit round on Windows (#3030)", () => {
  const rule = pathsRule(readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8"), "fit_paths");

  it.each([
    "e2e/app/dialog-fit/cases.ts",
    "e2e/app/dialog-fit/1440-bar.spec.ts",
    "e2e/app/dialog-fit-checks.spec.ts",
    "e2e/app/dialog-fit-link.spec.ts",
    "e2e/app/fits.ts",
    "apps/desktop/src/main/main-window.ts",
    "apps/desktop/src/main/window-options.ts",
    "apps/desktop/src/main/interface-zoom.ts",
    "apps/desktop/src/shared/title-bar.ts",
    "apps/desktop/src/renderer/shell/TitleBar.tsx",
  ])("runs them all for %s, a file there is", (path) => {
    expect(rule.test(path)).toBe(true);
    // One renamed would quietly stop counting.
    expect(existsSync(join(ROOT, path))).toBe(true);
  });

  it.each([
    "packages/editor-ui/src/components/dialog.tsx",
    "apps/desktop/src/renderer/shell/TitleBar.stories.tsx",
    "apps/desktop/src/renderer/shell/CanvasToolbar.tsx",
    "apps/desktop/src/main/window-state.ts",
    "apps/desktop/src/main/main-window.ts.orig",
    "e2e/app/fitsXts",
    "e2e/app/dialog-fits.ts",
    "e2e/app/small-window.spec.ts",
    ".github/workflows/ci.yml",
  ])("runs one for %s", (path) => {
    expect(rule.test(path)).toBe(false);
  });
});
