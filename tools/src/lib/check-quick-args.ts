// The quick check's command line (tools/src/check-quick.ts, #1472): read here, apart from the
// check, so tools/src/heavy-run.ts can refuse a bad one before the static checks and the wait
// (#2722) without loading Vitest.

import { isAbsolute, relative, resolve } from "node:path";

/**
 * `folder`, a folder in the repository at `root` given as a person types it (`tools`, `tools\`,
 * `./tools/`), as a path from `root` with forward slashes and a closing one: `tools/`. Throws for
 * one outside the repository, or the repository itself, which would leave every test out.
 */
export function exceptFolder(root: string, folder: string): string {
  // Backslashes made slashes first: on Linux and macOS a backslash is part of a name.
  const path = relative(root, resolve(root, folder.replaceAll("\\", "/"))).replaceAll("\\", "/");
  if (path === "" || path === ".." || path.startsWith("../") || isAbsolute(path)) {
    throw new Error(`--except takes a folder inside the repository, not ${folder}`);
  }
  return `${path}/`;
}

/**
 * The command line read as {@link argsOf} reads it, refused as the check would refuse it: an
 * `--except` without a folder, or with one outside the repository at `root`. heavy-run.ts asks
 * before the static checks and the wait, so a typo never waits its turn (#2722).
 */
export function checkedArgs(root: string, argv: readonly string[]): ReturnType<typeof argsOf> {
  const args = argsOf(argv);
  for (const folder of args.except) exceptFolder(root, folder);
  return args;
}

/**
 * The command line's changed files, the folders whose tests it leaves out (each
 * `--except <folder>`, #2366), and whether the static checks have passed already
 * (`--static-checked`, #2722).
 */
export function argsOf(argv: readonly string[]): {
  files: string[];
  except: string[];
  staticChecked: boolean;
} {
  const files: string[] = [];
  const except: string[] = [];
  let staticChecked = false;
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index] ?? "";
    if (arg === "--static-checked") staticChecked = true;
    else if (arg !== "--except") files.push(arg);
    else {
      const folder = argv[++index];
      if (folder === undefined || folder.startsWith("--")) {
        throw new Error("--except needs a folder: --except tools/");
      }
      except.push(folder);
    }
  }
  return { files, except, staticChecked };
}
