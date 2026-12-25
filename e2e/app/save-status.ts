import type { Locator, Page } from "@playwright/test";
import type { WebforgeApp } from "./launch.js";

/**
 * How long autosave waits after the last change before it saves: `IDLE_MS` in
 * apps/desktop/src/renderer/storage/autosave.ts, copied here as the tests can't import the
 * renderer. A test that must act before autosave's own save, as the Ctrl/Cmd+S test and a close
 * straight after an edit do, goes by it.
 */
export const IDLE_MS = 2_000;

/**
 * The title bar's save status: _Saved_, _Saving…_, or that a save failed (1.6). The bar has other
 * statuses (the editor's mode, #1749; the phone preview's), so it's the one that says which
 * (`data-status`). A failed save is its "Not saved" button, with the message read out after it
 * (#2447): its text is the two run together, so a test of a failure reads `data-status`, or the
 * button by its name.
 */
export function saveStatus(page: Page): Locator {
  return page.getByRole("banner").getByRole("status").and(page.locator("[data-status]"));
}

/**
 * Presses Ctrl/Cmd+S through Electron's input pipeline, as a real key press arrives: Playwright's
 * keyboard goes straight to the page and skips the main process's before-input-event, where main
 * takes the key (the page never sees it).
 */
export async function pressSave(app: WebforgeApp): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0]?.webContents;
    const modifiers = [process.platform === "darwin" ? "meta" : "control"] as (
      | "meta"
      | "control"
    )[];
    contents?.sendInputEvent({ type: "keyDown", keyCode: "S", modifiers });
    contents?.sendInputEvent({ type: "keyUp", keyCode: "S", modifiers });
  });
}
