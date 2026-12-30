import type { BrowserWindow, Dialog, MessageBoxOptions } from "electron";

/**
 * Asks with the system's message box, over `parent` when there's a window, and gives the button
 * chosen, by its place in `options.buttons`. `showMessageBox` is looked up on `dialog` at each
 * call, as E2E tests replace it.
 */
export async function messageBox(
  dialog: Pick<Dialog, "showMessageBox">,
  parent: BrowserWindow | undefined,
  options: MessageBoxOptions,
): Promise<number> {
  const { response } = await (parent === undefined
    ? dialog.showMessageBox(options)
    : dialog.showMessageBox(parent, options));
  return response;
}
