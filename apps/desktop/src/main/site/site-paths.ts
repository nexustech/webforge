import { createHash } from "node:crypto";
import { extname, posix, win32 } from "node:path";

/** File extension of a Webforge site (P1). */
export const PROJECT_EXTENSION = ".wforge";

/** Adds `.wforge` unless the path already ends with it (any letter case). */
export function withProjectExtension(path: string): string {
  return extname(path).toLowerCase() === PROJECT_EXTENSION ? path : `${path}${PROJECT_EXTENSION}`;
}

/**
 * The `.wforge` file passed on the command line: on Windows, double-clicking a site starts
 * Webforge with its path (P1 file association). macOS sends the app's `open-file` event instead.
 * Switches such as `--inspect` are skipped.
 */
export function findProjectArgument(argv: readonly string[]): string | undefined {
  return argv
    .slice(1)
    .find((arg) => !arg.startsWith("-") && extname(arg).toLowerCase() === PROJECT_EXTENSION);
}

/**
 * `path` in full, in the form that names one file on `platform`: lower-cased on Windows and macOS,
 * whose default volumes (NTFS, APFS) ignore case, and as written on Linux, where they don't (#1969).
 * On a case-sensitive macOS volume, which isn't the default, two files differing only in case
 * count as one, and every caller then takes the cautious path: it closes the open site first, or
 * refuses to write over it.
 */
export function normalisedPath(path: string, platform: NodeJS.Platform = process.platform): string {
  const full = platform === "win32" ? win32.resolve(path) : posix.resolve(path);
  return platform === "linux" ? full : full.toLowerCase();
}

/**
 * Whether two paths name the same file on `platform` ({@link normalisedPath}). On macOS, compared in
 * Unicode's composed form too: Finder and APFS give "Café" decomposed, a typed path is composed, and
 * APFS treats them as one file. NTFS and Linux's file systems keep the two as two files, so there
 * they're compared as written.
 */
export function samePath(
  a: string,
  b: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  const normalise = (path: string) => {
    const full = normalisedPath(path, platform);
    return platform === "darwin" ? full.normalize("NFC") : full;
  };
  return normalise(a) === normalise(b);
}

/**
 * The id of a site file, for its backups' folder and its Recent entry: the first 32 hex characters
 * of its {@link normalisedPath}'s SHA-256, so no path (which can name the person) is stored. It
 * hashes the path as Unicode gives it, without {@link samePath}'s composed form on macOS, as it always has:
 * a change would move every backup folder and Recent entry already made. A test pins it.
 */
export function siteFileId(path: string, platform: NodeJS.Platform = process.platform): string {
  return createHash("sha256").update(normalisedPath(path, platform)).digest("hex").slice(0, 32);
}
