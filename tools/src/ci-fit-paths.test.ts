import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { pathsRule } from "./lib/ci-jobs.test-helper.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const RENDERER = "apps/desktop/src/renderer";

/** What the two rows hold that moves nothing in them, and why. */
const LEFT_OUT: Readonly<Record<string, string>> = {
  "shell/CanvasToolbarHost.tsx": "gives the canvas toolbar the session's page and view",
  "shell/CommandLabel.tsx":
    "a command's words, which can change a menu row's width: Linux's rounds cover that",
  "shell/DeviceDialog.tsx": "a dialog the canvas toolbar opens",
  "shell/RetryingBoundary.tsx": "shows only when the canvas toolbar has failed",
};

/** The components a file of the renderer imports by a relative path: each one's name and file. */
function componentsOf(file: string): Map<string, string> {
  const text = readFileSync(join(ROOT, RENDERER, file), "utf8");
  const found = text.matchAll(/^import \{([^}]*)\} from "(\.[^"]*\/[A-Z]\w*)\.js";$/gm);
  return new Map(
    [...found].flatMap(([, names = "", path = ""]) =>
      names
        .split(",")
        .map((name): [string, string] => [
          name.trim(),
          `${join(dirname(file), path).replaceAll("\\", "/")}.tsx`,
        ]),
    ),
  );
}

/** The files of the title bar's two rows: what App.tsx puts in them, and what those are made of. */
function titleBarFiles(): string[] {
  const app = readFileSync(join(ROOT, RENDERER, "App.tsx"), "utf8");
  const rows = app.slice(app.indexOf("<TitleBar"), app.indexOf("<main"));
  const imported = componentsOf("App.tsx");
  const files = new Set(
    [...rows.matchAll(/<([A-Z]\w*)/g)].map(([, name = ""]) => imported.get(name) ?? name),
  );
  // A set's loop reaches what is added to it on the way.
  for (const file of files) for (const next of componentsOf(file).values()) files.add(next);
  return [...files].toSorted();
}

describe("ci.yml's fit_paths: what has a pull request run every dialog-fit round on Windows (#3030)", () => {
  const rule = pathsRule(readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8"), "fit_paths");

  it.each([
    "e2e/app/dialog-fit/cases.ts",
    "e2e/app/dialog-fit/1440-bar.spec.ts",
    "e2e/app/dialog-fit-checks.spec.ts",
    "e2e/app/dialog-fit-link.spec.ts",
    "e2e/app/fits.ts",
    "e2e/app/cut-text.ts",
    "e2e/app/menu-reasons.ts",
    "apps/desktop/src/main/main-window.ts",
    "apps/desktop/src/main/window-options.ts",
    "apps/desktop/src/main/interface-zoom.ts",
    "apps/desktop/src/shared/title-bar.ts",
    "apps/desktop/src/renderer/shell/TitleBar.tsx",
    "apps/desktop/src/renderer/shell/ToolRow.tsx",
    "apps/desktop/src/renderer/shell/CanvasToolbar.tsx",
    "apps/desktop/src/renderer/shell/toolbar-fit.ts",
    "packages/editor-ui/src/components/ui/dialog-styles.ts",
  ])("runs them all for %s, a file there is", (path) => {
    expect(rule.test(path)).toBe(true);
    // One renamed would quietly stop counting.
    expect(existsSync(join(ROOT, path))).toBe(true);
  });

  it.each([
    "packages/editor-ui/src/components/ui/dialog.tsx",
    "packages/editor-ui/src/theme.css",
    "packages/i18n/src/en.ts",
    "apps/desktop/src/renderer/shell/TitleBar.stories.tsx",
    "apps/desktop/src/renderer/shell/ShellLayout.tsx",
    "apps/desktop/src/main/window-state.ts",
    "apps/desktop/src/main/main-window.ts.orig",
    "e2e/app/fitsXts",
    "e2e/app/dialog-fits.ts",
    "e2e/app/small-window.spec.ts",
    ".github/workflows/ci.yml",
  ])("runs one for %s", (path) => {
    expect(rule.test(path)).toBe(false);
  });

  it("names every component the title bar's two rows are made of, or says why not (#3064)", () => {
    const files = titleBarFiles();
    // Both rows were read, and what's in them.
    expect(files).toEqual(
      expect.arrayContaining(["shell/AppMenu.tsx", "shell/CanvasToolbar.tsx", "shell/OnTag.tsx"]),
    );
    expect(files.filter((file) => !rule.test(`${RENDERER}/${file}`))).toEqual(
      Object.keys(LEFT_OUT),
    );
  });
});
