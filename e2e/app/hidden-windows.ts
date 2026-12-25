import type { ElectronApplication } from "@playwright/test";

// The app's hidden windows, whose pages have a scheme of their own: `webforge-component:` draws a
// site's own components, and `webforge-picture:` converts added pictures.

/** The hidden windows of `scheme` there are now: each one's address, process and window. */
export const hiddenWindows = (app: ElectronApplication, scheme: string) =>
  app.evaluate(
    ({ BrowserWindow }, start) =>
      BrowserWindow.getAllWindows()
        .filter(({ webContents }) => webContents.getURL().startsWith(start))
        .map((window) => ({
          url: window.webContents.getURL(),
          pid: window.webContents.getOSProcessId(),
          visible: window.isVisible(),
          focused: window.isFocused(),
        })),
    scheme,
  );

/**
 * Closes the editor's window as a person does, though one of `scheme` is there: not `app.quit()`,
 * which stops any hidden one from starting. Not waited for, as the app may end before it answers.
 */
export function closeEditorWindow(app: ElectronApplication, scheme: string): void {
  void app
    .evaluate(({ BrowserWindow }, start) => {
      BrowserWindow.getAllWindows()
        .find(({ webContents }) => !webContents.getURL().startsWith(start))
        ?.close();
    }, scheme)
    .catch(() => undefined);
}
