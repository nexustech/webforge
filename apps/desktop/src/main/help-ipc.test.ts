import { describe, expect, it, vi } from "vitest";
import { ipcContract } from "../shared/ipc-contract.js";
import {
  type ContractEntry,
  fakeIpc,
  TEST_APP_URL,
  trustedSender,
} from "./fake-ipc.test-helper.js";
import { registerHelpHandlers } from "./help-ipc.js";
import { IPC_FAILED } from "./ipc.js";

/** The editor's page, which main's own check trusts. */
const EDITOR = TEST_APP_URL;
const HELP = "file:///app/renderer/help.html";

/** The help handlers, with the windows' pages told apart as main tells them apart. */
function handlers(openExternal = vi.fn(async (_url: string) => undefined)) {
  const fake = fakeIpc();
  const help = { open: vi.fn(), isHelpPage: (url: string) => url === HELP };
  registerHelpHandlers(fake.ipc, trustedSender, help, openExternal);
  // Called from the window whose page is `from` (#1981).
  const invoke = (entry: ContractEntry, from: string, ...args: unknown[]) =>
    fake.invokeFrom(from, entry, ...args);
  return { invoke, help, openExternal };
}

describe("registerHelpHandlers (5.4b)", () => {
  it("opens Help at a page and heading for the editor's window only", async () => {
    const { invoke, help } = handlers();
    expect(await invoke(ipcContract.helpOpen, EDITOR, { page: "site-check", anchor: "tips" })).toBe(
      true,
    );
    expect(help.open).toHaveBeenCalledWith({ page: "site-check", anchor: "tips" });

    await expect(invoke(ipcContract.helpOpen, HELP, { page: "export" })).rejects.toThrow(
      IPC_FAILED,
    );
    await expect(invoke(ipcContract.helpOpen, EDITOR, { page: "../secrets" })).rejects.toThrow(
      IPC_FAILED,
    );
    expect(help.open).toHaveBeenCalledOnce();
  });

  it("opens a page on the web for the Help window only, and never another kind of address", async () => {
    const { invoke, openExternal } = handlers();
    expect(await invoke(ipcContract.helpOpenExternal, HELP, "https://www.example.org/help")).toBe(
      true,
    );
    expect(openExternal).toHaveBeenCalledWith("https://www.example.org/help");

    await expect(
      invoke(ipcContract.helpOpenExternal, EDITOR, "https://www.example.org/"),
    ).rejects.toThrow(IPC_FAILED);
    await expect(invoke(ipcContract.helpOpenExternal, HELP, "file:///etc/passwd")).rejects.toThrow(
      IPC_FAILED,
    );
    await expect(invoke(ipcContract.helpOpenExternal, HELP, "javascript:alert(1)")).rejects.toThrow(
      IPC_FAILED,
    );
    expect(openExternal).toHaveBeenCalledOnce();
  });

  it("says when the browser couldn't open it", async () => {
    const { invoke } = handlers(vi.fn(async () => Promise.reject(new Error("no browser"))));
    expect(await invoke(ipcContract.helpOpenExternal, HELP, "https://www.example.org/")).toBe(
      false,
    );
  });
});
