import { describe, expect, it, vi } from "vitest";
import { helpChannels, helpWindowChannels } from "../shared/ipc/help.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { registerHelpHandlers } from "./help-ipc.js";
import { IPC_FAILED } from "./ipc.js";

const HELP = "file:///app/renderer/help.html";

/** The help handlers, with the windows' pages told apart as main tells them apart (#1981). */
function handlers(openExternal = vi.fn(async (_url: string) => undefined)) {
  const fake = fakeIpc();
  const help = { open: vi.fn(), isHelpPage: (url: string) => url === HELP };
  // The editor's page only, as startApp's check is: the app's page, and not the Help window's.
  const isEditor = (url: string) => trustedSender(url) && !help.isHelpPage(url);
  registerHelpHandlers(fake.ipc, isEditor, help, openExternal);
  return { fake, help, openExternal };
}

describe("registerHelpHandlers (5.4b)", () => {
  it("opens Help at a page and heading for the editor's window only", async () => {
    const { fake, help } = handlers();
    // From the editor's page, the app's own.
    expect(await fake.invoke(helpChannels.open, { page: "site-check", anchor: "tips" })).toBe(true);
    expect(help.open).toHaveBeenCalledWith({ page: "site-check", anchor: "tips" });

    await expect(fake.invokeFrom(HELP, helpChannels.open, { page: "export" })).rejects.toThrow(
      IPC_FAILED,
    );
    await expect(fake.invokeRaw(helpChannels.open, { page: "../secrets" })).rejects.toThrow(
      IPC_FAILED,
    );
    expect(help.open).toHaveBeenCalledOnce();
  });

  it("opens a page on the web for the Help window only, and never another kind of address", async () => {
    const { fake, openExternal } = handlers();
    // Calls from the Help window's page, which isn't the app's, so through invokeFrom.
    expect(
      await fake.invokeFrom(HELP, helpWindowChannels.openExternal, "https://www.example.org/help"),
    ).toBe(true);
    expect(openExternal).toHaveBeenCalledWith("https://www.example.org/help");

    await expect(
      fake.invoke(helpWindowChannels.openExternal, "https://www.example.org/"),
    ).rejects.toThrow(IPC_FAILED);
    await expect(
      fake.invokeFrom(HELP, helpWindowChannels.openExternal, "file:///etc/passwd"),
    ).rejects.toThrow(IPC_FAILED);
    await expect(
      fake.invokeFrom(HELP, helpWindowChannels.openExternal, "javascript:alert(1)"),
    ).rejects.toThrow(IPC_FAILED);
    expect(openExternal).toHaveBeenCalledOnce();
  });

  it("says when the browser couldn't open it", async () => {
    const { fake } = handlers(vi.fn(async () => Promise.reject(new Error("no browser"))));
    expect(
      await fake.invokeFrom(HELP, helpWindowChannels.openExternal, "https://www.example.org/"),
    ).toBe(false);
  });
});
