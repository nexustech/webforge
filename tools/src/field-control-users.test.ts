import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/** The repository's root. */
const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** Folders no source of ours is in. */
const SKIPPED = new Set(["node_modules", "dist", "out", "storybook-static", ".turbo"]);

/**
 * Who may draw a field's look with editor-ui's `fieldControlClass` outside editor-ui, and why
 * (#2140). Everyone else uses editor-ui's `Input`, `Textarea`, `Select` or a form field.
 */
const ALLOWED: Readonly<Record<string, string>> = {
  // Its width follows the page title it measures, which editor-ui's `Select` leaves to its
  // caller, so it stays a native select of its own (#2050).
  "apps/desktop/src/renderer/shell/CanvasToolbar.tsx": "the page picker's select (#2050)",
};

/** Our source files under `folder`, tests and stories left out. */
function sources(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return SKIPPED.has(entry.name) ? [] : sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.(test|stories)\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

/** The files outside editor-ui that use `fieldControlClass`, relative to the root, `/`-separated. */
function usersOutsideEditorUi(): string[] {
  return [join(ROOT, "apps"), join(ROOT, "packages")]
    .flatMap(sources)
    .map((path) => relative(ROOT, path).replaceAll("\\", "/"))
    .filter((path) => !path.startsWith("packages/editor-ui/"))
    .filter((path) => /\bfieldControlClass\b/.test(readFileSync(join(ROOT, path), "utf8")))
    .toSorted();
}

describe("fieldControlClass outside editor-ui (#2140)", () => {
  it("is used only where the list says why, so a hand-built input isn't the way round Input again", () => {
    expect(usersOutsideEditorUi()).toEqual(Object.keys(ALLOWED).toSorted());
  });
});
