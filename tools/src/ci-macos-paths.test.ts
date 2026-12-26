import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** ci.yml's `macos_paths`: what has a pull request run macOS's packaged app (#2215, #2910). */
function macosPaths(): RegExp {
  const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
  const found = /^\s*macos_paths='([^']+)'$/m.exec(ci);
  if (found?.[1] === undefined) throw new Error("ci.yml has no macos_paths line");
  // An ERE with nothing JavaScript reads differently: groups, alternation, escapes and anchors.
  return new RegExp(found[1]);
}

describe("ci.yml's macos_paths", () => {
  const rule = macosPaths();

  it.each([
    "apps/desktop/src/main/index.ts",
    "apps/desktop/src/preload/index.ts",
    "apps/desktop/src/shared/ipc.ts",
    "apps/desktop/src/worker/export-worker.ts",
    "apps/desktop/src/renderer/main.tsx",
    "apps/desktop/src/renderer/index.html",
    "apps/desktop/src/renderer/public/startup-theme.js",
    "apps/desktop/src/renderer/editor-start.tsx",
    "apps/desktop/src/renderer/error-reporting.ts",
    "apps/desktop/electron-builder.yml",
    "apps/desktop/electron.vite.config.ts",
    "apps/desktop/build/icon.icns",
    "apps/desktop/branding/logo.svg",
    "apps/desktop/scripts/after-pack.ts",
    "apps/desktop/package.json",
    ".github/workflows/ci.yml",
    "e2e/app/launch.ts",
    "e2e/app/test.ts",
    "e2e/processes.ts",
    "e2e/cdp-app.ts",
    "e2e/app-output.ts",
    "e2e/playwright.packaged.config.ts",
    "e2e/packaged/packaged-app.spec.ts",
    // The screen-fit checks, which measure macOS's traffic lights (#2307).
    "e2e/app/fits.ts",
    // dialog-fit's rounds, a spec file each in its folder (#2739), and its other specs.
    "e2e/app/dialog-fit/960-dark.spec.ts",
    "e2e/app/dialog-fit/1440-150.spec.ts",
    "e2e/app/dialog-fit-link.spec.ts",
    "e2e/app/dialog-fit-checks.spec.ts",
    "e2e/app/dialog-fit/cases.ts",
    "e2e/app/dialog-fit/round.ts",
    "e2e/app/small-window.spec.ts",
  ])("turns macOS on for %s", (path) => {
    expect(rule.test(path)).toBe(true);
  });

  it.each([
    "packages/editor-ui/src/dialog.tsx",
    "apps/desktop/src/renderer/App.tsx",
    "apps/desktop/src/renderer/main.tsx.bak",
    "apps/desktop/src/renderer/editor/canvas.tsx",
    "packages/storage/src/site-file.ts",
    "e2e/app/pages.spec.ts",
    "e2e/app/launch.ts.orig",
    "e2e/app/dialog-fits.ts",
    // Near misses of dialog-fit's spec files (#2739).
    "e2e/app/dialog-fitting.spec.ts",
    "e2e/app/dialog-fit.spec.ts",
    "e2e/app/dialog-fit-960-dark.spec.ts",
    "e2e/app/dialog-fit-checksXspec.ts",
    "e2e/app/fits.ts.orig",
    // A dot escaped: any other character there isn't the file.
    "e2e/app/fitsXts",
    "e2e/app/small-windowXspec.ts",
    ".github/workflows/merge-queue.yml",
    "package.json",
    "docs/commands.md",
  ])("leaves macOS off for %s", (path) => {
    expect(rule.test(path)).toBe(false);
  });
});
