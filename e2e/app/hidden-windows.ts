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
 * Watches for hidden windows of `scheme` from now on, so what they were is known once they've
 * closed too. The function it gives answers each one opened since, when its page started to load, and
 * whether it was ever shown or focused.
 */
export async function watchHiddenWindows(app: ElectronApplication, scheme: string) {
  const watched = await app.evaluateHandle(({ app: main }) => {
    const windows: { url: string; at: number; shown: boolean; focused: boolean }[] = [];
    main.on("browser-window-created", (_event, window) => {
      const opened = { url: "", at: 0, shown: window.isVisible(), focused: false };
      windows.push(opened);
      window.webContents.on("did-start-navigation", ({ url }) => {
        opened.url = url;
        opened.at = Date.now();
      });
      window.on("show", () => {
        opened.shown = true;
      });
      window.on("focus", () => {
        opened.focused = true;
      });
    });
    return windows;
  });
  return () =>
    watched.evaluate(
      (windows, start) => windows.filter(({ url }) => url.startsWith(start)),
      scheme,
    );
}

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
