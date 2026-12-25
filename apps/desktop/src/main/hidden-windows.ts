import type { BrowserWindow } from "electron";

/** Objects marked as of one kind, held no longer than anything else holds them. */
function createMarks() {
  const marked = new WeakSet<object>();
  return {
    add(object: object): void {
      marked.add(object);
    },
    is(object: unknown): boolean {
      return typeof object === "object" && object !== null && marked.has(object);
    },
  } as const;
}

/**
 * The windows no one sees: those pages are drawn in, off screen (`page-capture.ts`, 5.22, #1561),
 * and the sealed ones (`sealed-windows.ts`). They are
 * `BrowserWindow`s like the editor's, so `BrowserWindow.getAllWindows()` lists them, and on macOS
 * one was listed first while it drew: main then sent the editor's messages (an AI app's request, a
 * flush) to it, and nothing answered. Kept here, apart from what makes them, so main can tell them
 * apart without loading the capture at start-up (#892).
 */
export const hiddenWindows = createMarks();

/**
 * The web contents of the sealed windows (`sealed-windows.ts`), where a site's own components are
 * drawn (6.23) and pictures converted (#2861). What someone else made can crash one, which is no
 * crash of Webforge's, so the crash handlers leave theirs to what works in them.
 */
export const sealedContents = createMarks();

/**
 * The editor's windows: every window but Help's and the {@link hiddenWindows}. The one place main
 * asks Electron for all of them (a test holds it to that), so a new kind of window is left out of
 * every list at once.
 */
export function editorWindows(
  windows: Pick<typeof BrowserWindow, "getAllWindows">,
  helpWindows: { is(window: unknown): boolean },
): BrowserWindow[] {
  return windows
    .getAllWindows()
    .filter((window) => !helpWindows.is(window) && !hiddenWindows.is(window));
}
