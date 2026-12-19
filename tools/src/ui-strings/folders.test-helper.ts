import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach } from "vitest";

/**
 * Makes a folder holding `files`, by their paths within it, for the tests of one `describe` (call
 * it at the top of the `describe`); each is deleted after the test that made it.
 */
export function folderMaker(): (files: Record<string, string>) => string {
  const folders: string[] = [];
  afterEach(() => {
    for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
  });

  /** A folder holding `files`, by their paths within it. */
  return (files) => {
    const folder = mkdtempSync(join(tmpdir(), "empty-states-"));
    folders.push(folder);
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
