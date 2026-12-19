import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * Makes a folder holding `files`, by their paths within it, in a folder `tempDir` makes: pass
 * test-utils' `tempDirFactory`, which removes each after its test (a test helper can't import
 * test-utils itself).
 */
export function folderMaker(
  tempDir: () => string,
): (files: Readonly<Record<string, string>>) => string {
  return (files) => {
    const folder = tempDir();
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), text);
    }
    return folder;
  };
}

/** An empty state written by hand, as `pnpm ui-strings` fails one. */
export const HAND_WRITTEN =
  'export const A = () => <p className="text-muted-foreground">{t("pages.none")}</p>;';
