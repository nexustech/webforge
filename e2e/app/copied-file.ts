import { pathToFileURL } from "node:url";
import type { ElectronApplication } from "@playwright/test";

/** Puts the file at `path` on the clipboard, as copying it in the file manager does. */
export const copyFile = (app: ElectronApplication, path: string): Promise<void> =>
  app.evaluate(async ({ clipboard, ClipboardItem }, uri) => {
    await clipboard.write([
      new ClipboardItem({ "text/uri-list": new Blob([uri], { type: "text/uri-list" }) }),
    ]);
  }, pathToFileURL(path).href);
