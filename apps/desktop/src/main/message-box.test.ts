import type { BrowserWindow, Dialog } from "electron";
import { expect, it, vi } from "vitest";
import { messageBox } from "./message-box.js";

it("asks over the window when there is one, and gives the button chosen", async () => {
  const showMessageBox = vi.fn(async (..._args: unknown[]) => ({ response: 1 }));
  const dialog = { showMessageBox } as unknown as Pick<Dialog, "showMessageBox">;
  const window = {} as BrowserWindow;
  const options = { message: "Close anyway?", buttons: ["Keep Working", "Close Without Saving"] };

  expect(await messageBox(dialog, window, options)).toBe(1);
  expect(await messageBox(dialog, undefined, options)).toBe(1);
  expect(showMessageBox.mock.calls).toEqual([[window, options], [options]]);
});
