import { rmSync, statSync } from "node:fs";
import { basename, dirname } from "node:path";
import { type FileIdentity, fileIdentity } from "@webforge/storage";
import type { MadeFile } from "../../shared/ipc/project.js";
import type { ProjectResult } from "../../shared/ipc-contract.js";
import { logFailure } from "../log.js";

/** What the window is told of the new site saved at `path`: never its whole path. */
export const madeFile = (path: string): MadeFile => ({
  fileName: basename(path),
  folder: basename(dirname(path)),
});

/** Whether nothing is at `path` for certain: one that can't be looked at may hold a file. */
export function nothingAt(path: string): boolean {
  try {
    return statSync(path, { throwIfNoEntry: false }) === undefined;
  } catch {
    return false;
  }
}

/** What there is to say of a new site that couldn't be made, or was and wouldn't open. */
type NotMade = Extract<ProjectResult, { status: "failed" }>;

/** The making of one new site: {@link beforeMaking}. */
type Making = {
  /** Its file is at its path: `file` tells it apart. */
  readonly placed: (file: FileIdentity) => void;
  /** It couldn't be made, or opened: removes the file it left, if it may, and says what to say. */
  readonly failed: () => NotMade;
};

/**
 * Looks at `path` just before a new site is made there (#3162). A new site's file is moved into
 * place whole, then opened: one that then won't open would stay, and a second try under another
 * name would leave two. Once the making has `failed`:
 *
 * - **Its file was never put in place:** whatever is there is somebody else's, such as one a synced
 *   folder has just brought, so it's left alone.
 * - **No file was there before it:** it goes, but only if the file there is certainly still the one
 *   put there, as it goes for good.
 * - **Otherwise** what's there stays, and the failure names it and its folder: the new site in place
 *   of a file the person chose to replace, or may have, as the path couldn't be looked at; or one
 *   that can't be told apart, or removed.
 */
export function beforeMaking(path: string): Making {
  const free = nothingAt(path);
  let made: { readonly file: FileIdentity } | undefined;
  return {
    placed: (file) => {
      made = { file };
    },
    failed: () => {
      const notMade: NotMade = { status: "failed", reason: "not-made" };
      if (made === undefined || nothingAt(path)) return notMade;
      if (free && made.file !== undefined && fileIdentity(path) === made.file) {
        try {
          rmSync(path);
          return notMade;
        } catch (error) {
          logFailure("Webforge could not remove a new site it couldn't open", error);
        }
      }
      return { ...notMade, made: madeFile(path) };
    },
  };
}
