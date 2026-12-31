import { statSync } from "node:fs";

/**
 * Tells the file at a path apart from any other there, as {@link fileIdentity} reads it. Undefined
 * when it can't be told, so nothing is ever taken for it.
 */
export type FileIdentity = string | undefined;

/**
 * Which file is at `path` (#3162): its device, inode, size and modified time, which a rename keeps.
 * Undefined when there's none, it can't be read, or any part is 0, as some network drives give.
 */
export function fileIdentity(path: string): FileIdentity {
  try {
    const { dev, ino, size, mtimeNs } = statSync(path, { bigint: true });
    const parts = [dev, ino, size, mtimeNs];
    return parts.includes(0n) ? undefined : parts.join(":");
  } catch {
    return undefined;
  }
}
