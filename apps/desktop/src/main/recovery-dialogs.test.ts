import { beforeEach, describe, expect, it, vi } from "vitest";
import { recoveryDialogs } from "./recovery-dialogs.js";

const electron = vi.hoisted(() => ({
  BrowserWindow: { getFocusedWindow: vi.fn() },
  dialog: { showMessageBox: vi.fn(), showOpenDialog: vi.fn() },
  shell: { showItemInFolder: vi.fn() },
}));
vi.mock("electron", () => electron);

const question = {
  why: "damaged",
  backup: { path: "a.wforge", takenAt: new Date(0) },
  newest: true,
  newestNeedsUpdate: false,
  again: false,
} as const;

describe("recoveryDialogs (#3164)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    electron.dialog.showMessageBox.mockResolvedValue({ response: 0 });
    electron.dialog.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });
  });

  it("shows every box over the window the opening started in, whatever has the focus since", async () => {
    const window = { isDestroyed: () => false };
    electron.BrowserWindow.getFocusedWindow.mockReturnValue(window);
    const dialogs = recoveryDialogs();
    electron.BrowserWindow.getFocusedWindow.mockReturnValue(null);

    expect(await dialogs.ask(question)).toBe("restore");
    expect(await dialogs.chooseBackup("backups")).toBeUndefined();
    await dialogs.notPutBack("Bakery (damaged).wforge");

    expect(electron.dialog.showMessageBox.mock.calls.map(([over]) => over)).toEqual([
      window,
      window,
    ]);
    expect(electron.dialog.showOpenDialog.mock.calls[0]?.[0]).toBe(window);
  });

  it("shows a box by itself with no window, as at launch or once it has closed", async () => {
    electron.BrowserWindow.getFocusedWindow.mockReturnValueOnce({ isDestroyed: () => true });
    await recoveryDialogs().ask(question);
    electron.BrowserWindow.getFocusedWindow.mockReturnValue(null);
    await recoveryDialogs().ask(question);

    for (const call of electron.dialog.showMessageBox.mock.calls) expect(call).toHaveLength(1);
  });

  it("shows the site's own file in its folder when it couldn't be put back, if asked", async () => {
    await recoveryDialogs().notPutBack("Bakery (damaged).wforge");
    expect(electron.shell.showItemInFolder).toHaveBeenCalledExactlyOnceWith(
      "Bakery (damaged).wforge",
    );
    electron.dialog.showMessageBox.mockResolvedValue({ response: 1 });
    await recoveryDialogs().notPutBack("Bakery (damaged).wforge");
    expect(electron.shell.showItemInFolder).toHaveBeenCalledOnce();
  });
});
