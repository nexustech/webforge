import type { Locator, Page } from "@playwright/test";
import type { WebforgeApp } from "./launch.js";
import { answerInMain } from "./main-answers.js";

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
    // The editor's: once a site's own component has been checked or drawn, a hidden window is listed
    // too, at times first, and a key sent there saves nothing.
    const contents = BrowserWindow.getAllWindows().find(({ webContents }) =>
      webContents.getURL().startsWith("webforge-app:"),
    )?.webContents;
    const modifiers = [process.platform === "darwin" ? "meta" : "control"] as (
      | "meta"
      | "control"
    )[];
    contents?.sendInputEvent({ type: "keyDown", keyCode: "S", modifiers });
    contents?.sendInputEvent({ type: "keyUp", keyCode: "S", modifiers });
  });
}

/** The channel a save goes through (`project.commit` in shared/ipc/project.ts). */
const COMMIT = "project:commit";

/**
 * Main's answer to a save it refuses: on a disk that can't keep an older version's copy (#1525),
 * which autosave tries again, or as the site is read-only, after which it saves nothing until the
 * site is opened again (#2468).
 */
const refused = (reason: "no-copy" | "read-only") =>
  ({ answer: { status: "failed", reason } }) as const;

/**
 * Has main refuse every save until the function it returns lets saves through again: for a failed
 * save's "Not saved" (#2447). With `read-only`, letting them through saves nothing: open the site again.
 *
 * Closing the app would then ask about the unsaved changes and wait (#3018), so it's answered with
 * Close Without Saving, unless the test answers it itself ({@link answerUnsaved}).
 */
export async function failSaves(
  app: WebforgeApp,
  reason: "no-copy" | "read-only" = "no-copy",
): Promise<() => Promise<void>> {
  await answerUnsaved(app, "Close Without Saving");
  return answerInMain(app, COMMIT, refused(reason));
}

/**
 * Has main leave every save unanswered until the function it returns lets them go, so the save
 * status stays "Saving…" (#2515): saved then, or refused with `thenRefused`.
 */
export async function holdSaves(
  app: WebforgeApp,
  { thenRefused = false } = {},
): Promise<() => Promise<void>> {
  if (thenRefused) await answerUnsaved(app, "Close Without Saving");
  return answerInMain(app, COMMIT, { held: true, ...(thenRefused ? refused("no-copy") : {}) });
}

/** The system box's question before unsaved changes are lost (#3018), as main asked for it. */
export type UnsavedAsked = { readonly detail: string; readonly buttons: readonly string[] };

/**
 * Answers main's question about unsaved changes (`unsaved-question.ts`) with `button` from now on,
 * in place of the system's own box, which a test can't press: `asked` gives each one asked since.
 */
export async function answerUnsaved(
  app: WebforgeApp,
  button: "Keep Working" | "Close Without Saving",
): Promise<{ asked(): Promise<UnsavedAsked[]> }> {
  await app.evaluate(({ dialog }, button) => {
    const asked: UnsavedAsked[] = [];
    Object.assign(globalThis, { e2eUnsavedAsked: asked });
    Object.assign(dialog, {
      showMessageBox: async (...args: unknown[]) => {
        const options = args.at(-1) as UnsavedAsked;
        asked.push({ detail: options.detail, buttons: options.buttons });
        const response = options.buttons.indexOf(button);
        if (response === -1) throw new Error(`No "${button}" in ${options.buttons.join(", ")}`);
        return { response, checkboxChecked: false };
      },
    });
  }, button);
  return {
    asked: () =>
      app.evaluate(
        () => (globalThis as unknown as { e2eUnsavedAsked: UnsavedAsked[] }).e2eUnsavedAsked,
      ),
  };
}
