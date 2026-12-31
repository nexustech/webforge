import { rmSync, statSync } from "node:fs";
import { basename, dirname } from "node:path";
import { errnoOf } from "@webforge/errors";
import type { MadeFile } from "../../shared/ipc/project.js";
import type { ProjectResult } from "../../shared/ipc-contract.js";
import { logFailure } from "../log.js";

/** Which file is at `path` now: none, one told apart from any other there, or it can't be told. */
function fileAt(path: string): string | "none" | "unknown" {
  try {
    const { dev, ino, size, mtimeNs } = statSync(path, { bigint: true });
    return [dev, ino, size, mtimeNs].join(":");
  } catch (error) {
    return errnoOf(error) === "ENOENT" ? "none" : "unknown";
  }
}

/** What the window is told of the new site saved at `path`: never its whole path. */
export const madeFile = (path: string): MadeFile => ({
  fileName: basename(path),
  folder: basename(dirname(path)),
});

/** What there is to say of a new site that couldn't be made, or was and wouldn't open. */
type NotMade = Extract<ProjectResult, { status: "failed" }>;

/**
 * Looks at `path` just before a new site is made there (#3162), and answers what to call once that
 * has failed. A new site's file is moved into place whole, then opened: one that then won't open
 * would stay, and a second try under another name would leave two.
 *
 * - **No file was there:** the new one goes, as this call made it, and the site wasn't made.
 * - **The person chose to replace a file:** theirs has gone already, so the new one stays, and the
 *   failure names it and its folder. One that can't be removed, or told from what was there, stays
 *   the same way.
 */
export function beforeMaking(path: string): () => NotMade {
  const before = fileAt(path);
  return () => {
    const now = fileAt(path);
    if (now === before || now === "none") return { status: "failed", reason: "not-made" };
    if (before === "none") {
      try {
        rmSync(path);
        return { status: "failed", reason: "not-made" };
      } catch (error) {
        logFailure("Webforge could not remove a new site it couldn't open", error);
      }
    }
    return {
      status: "failed",
      reason: "not-made",
      made: madeFile(path),
    };
  };
}
