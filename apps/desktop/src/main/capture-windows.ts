/**
 * The windows pages are drawn in, off screen (`page-capture.ts`): a page saved as a picture or a
 * PDF (5.22), and a version's picture (#1561). They are `BrowserWindow`s like the editor's, so
 * `BrowserWindow.getAllWindows()` lists them, and on macOS one was listed first while it drew: main
 * then sent the editor's messages (an AI app's request, a flush) to it, and nothing answered.
 * Main leaves them out wherever it looks for the editor's window (`app.ts`). Kept here, apart from
 * `page-capture.ts`, so main can tell them apart without loading the capture at start-up (#892).
 */
const drawing = new WeakSet<object>();

export const captureWindows = {
  /** Marks `window` as one a page is drawn in. */
  add(window: object): void {
    drawing.add(window);
  },
  /** Whether `window` is one a page is drawn in. */
  is(window: unknown): boolean {
    return typeof window === "object" && window !== null && drawing.has(window);
  },
} as const;
