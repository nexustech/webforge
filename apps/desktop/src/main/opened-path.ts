/**
 * Opens `path` with `openPath` (Electron's `shell.openPath`), and whether it opened. Electron
 * answers why it didn't instead of failing, and an empty string when it did.
 */
export async function openedPath(
  openPath: (path: string) => Promise<string>,
  path: string,
): Promise<boolean> {
  try {
    return (await openPath(path)) === "";
  } catch {
    return false;
  }
}
