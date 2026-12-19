// `pnpm ui-strings` refuses a folder that holds no file its option's pass reads, before any pass
// runs (#2423, #2427).

import { listFiles } from "@webforge/tools/lib/files";

/** A folder option of `pnpm ui-strings`: its name, the folders given and the files its pass reads. */
export type FolderOption = {
  readonly option: string;
  readonly folders: readonly string[];
  readonly keep: (name: string) => boolean;
};

/**
 * The folders that hold no file their option's pass reads, each as `<option> <folder>`. A folder
 * that's gone throws, but one whose sources moved out would find nothing and pass, so the check
 * refuses it (#2423, #2427).
 */
export function foldersWithNothingToCheck(options: readonly FolderOption[]): string[] {
  return options.flatMap(({ option, folders, keep }) =>
    folders
      .filter((folder) => listFiles(folder, keep).length === 0)
      .map((folder) => `${option} ${folder}`),
  );
}

/** The folders with nothing to check, for the terminal. */
export function formatFoldersWithNothingToCheck(bare: readonly string[]): string {
  return [
    `Nothing to check in ${bare.length} folder(s) given to pnpm ui-strings: each holds no file its pass reads. If the sources moved, point the option in package.json's ui-strings script at where they are now (#2427):`,
    ...bare.map((each) => `  ${each}`),
  ].join("\n");
}
