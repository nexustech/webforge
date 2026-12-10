import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

// What `pnpm code-health` counts as product code (#2276): the rule the coordinating session's hand
// count of 10 Dec 2026 used (main f21be1ac1: 189,303 lines, 95 files over 400, 4 over 1,000), so the
// first week's comparison measures the code and not a change in counting. Coverage's excludes in
// vitest.config.ts are another rule: they also leave out entry points, which are product code.
// Imported as `@webforge/tools/lib/product-files`.

/** The folders product code is in, from the repository's root. */
export const PRODUCT_ROOTS = ["packages", "apps", "tools"] as const;

/**
 * Paths holding any of these aren't product code: tests, stories, fixtures, golden files, test
 * helpers, generated files, and what's built or installed.
 */
export const NOT_PRODUCT = [
  ".test.",
  ".spec.",
  ".stories.",
  ".d.ts",
  "/test/",
  "/tests/",
  "e2e/",
  "golden",
  "fixture",
  "test-helper",
  "/testing/",
  "__snapshots__",
  ".gen.",
  "generated",
  "/node_modules/",
  "/dist/",
] as const;

/**
 * This rule's version: a snapshot records it, and `--compare` refuses two taken under different
 * rules. Raise it whenever {@link PRODUCT_ROOTS} or {@link NOT_PRODUCT} changes.
 */
export const PRODUCT_RULE_VERSION = 1;

/** Whether the file at `path` (from the repository's root, with `/`) is product code. */
export function isProductFile(path: string): boolean {
  const inRoot = PRODUCT_ROOTS.some((root) => path.startsWith(`${root}/`));
  const source = path.endsWith(".ts") || path.endsWith(".tsx");
  return inRoot && source && !NOT_PRODUCT.some((part) => `/${path}`.includes(part));
}

/** The product folders the checkout at `root` has. */
export const productRootsIn = (root: string) =>
  PRODUCT_ROOTS.filter((folder) => existsSync(join(root, folder)));

/** Folders never walked into: installed, built or the tools' own. */
const SKIPPED_FOLDERS = new Set(["node_modules", "dist", "coverage", "storybook-static"]);

/**
 * Every product file under `root`, by its path from `root` (with `/`), sorted. It walks each
 * product folder itself, never into `node_modules` or a built folder: pnpm links a package's
 * dependencies there, and reading them first to drop them later took minutes.
 */
export function listProductFiles(root: string): string[] {
  const found: string[] = [];
  const walk = (folder: string) => {
    for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
      const path = `${folder}/${entry.name}`;
      if (entry.isDirectory()) {
        // Dot-folders are walked: `.storybook`'s configs are product code, as the baseline counted.
        if (!SKIPPED_FOLDERS.has(entry.name)) walk(path);
      } else if (entry.isFile() && isProductFile(path)) {
        found.push(path);
      }
    }
  };
  for (const folder of productRootsIn(root)) walk(folder);
  return found.toSorted();
}
