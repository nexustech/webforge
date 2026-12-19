import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";

/**
 * Makes a folder holding `files`, by their paths within it, for the tests of one `describe` (call
 * it at the top of the `describe`); each is deleted after the test that made it.
 */
export function folderMaker(): (files: Readonly<Record<string, string>>) => string {
  const tempDir = tempDirFactory("empty-states-");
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
