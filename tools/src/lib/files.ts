import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

// Walking the repository's files for the checks that read them (#1985): `pnpm react-compiler` and
// `pnpm ui-strings` list a folder's files the same way and report each problem by its path from
// the repository's root. Imported as `@webforge/tools/lib/files`.

/**
 * Every file under `folder` whose name `keep` takes, recursively, skipping `node_modules`, sorted.
 * `keep` is given each file's name, such as `Panel.tsx`.
 */
export function listFiles(folder: string, keep: (name: string) => boolean): string[] {
  return readdirSync(folder, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && keep(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => !path.split(/[\\/]/).includes("node_modules"))
    .toSorted();
}

/** Whether a file is source, TS or TSX: not a test, a story or a `.d.ts`. */
export const isSourceFile = (name: string): boolean =>
  /\.tsx?$/.test(name) && !/\.(test|stories|d)\.tsx?$/.test(name);

/** `path` from `root`, with forward slashes on every system: how a check names a file. */
export function repoPath(root: string, path: string): string {
  return relative(root, path).replaceAll("\\", "/");
}

/**
 * What `find` finds in each file under `folders` that `keep` takes ({@link listFiles}), folder by
 * folder. `find` is given the file's text and its {@link repoPath} from `root`.
 */
export function checkFolders<T>(
  folders: readonly string[],
  root: string,
  keep: (name: string) => boolean,
  find: (text: string, path: string) => T[],
): T[] {
  return folders.flatMap((folder) =>
    listFiles(folder, keep).flatMap((path) =>
      find(readFileSync(path, "utf8"), repoPath(root, path)),
    ),
  );
}
