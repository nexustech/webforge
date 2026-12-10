import { describe, expect, it, vi } from "vitest";
import { ipcContract } from "../shared/ipc-contract.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { GUIDE_ADDRESSES, registerGuideHandlers } from "./guides.js";
import { IPC_FAILED } from "./ipc.js";

/** The guides' call, registered as the app registers it (#1981). */
function setUp(openExternal: (url: string) => Promise<void>) {
  const fake = fakeIpc();
  registerGuideHandlers(fake.ipc, trustedSender, openExternal);
  return fake;
}

describe("registerGuideHandlers (3.17)", () => {
  it("opens each guide's own page, on Google's https site", async () => {
    const openExternal = vi.fn(async () => undefined);
    const { invoke } = setUp(openExternal);

    expect(await invoke(ipcContract.openGuide, "businessProfile")).toBe(true);
    expect(await invoke(ipcContract.openGuide, "searchConsole")).toBe(true);

    expect(openExternal.mock.calls).toEqual([
      [GUIDE_ADDRESSES.businessProfile],
      [GUIDE_ADDRESSES.searchConsole],
    ]);
    for (const address of [GUIDE_ADDRESSES.businessProfile, GUIDE_ADDRESSES.searchConsole]) {
      expect(new URL(address).protocol).toBe("https:");
      expect(new URL(address).hostname).toMatch(/(^|\.)google\.com$/);
    }
  });

  it("opens OpenRouter's page for adding credit, for the assistant's out of credit (5.20)", async () => {
    const openExternal = vi.fn(async () => undefined);
    expect(await setUp(openExternal).invoke(ipcContract.openGuide, "openRouterCredits")).toBe(true);
    expect(openExternal).toHaveBeenCalledWith("https://openrouter.ai/settings/credits");
  });

  it("opens nothing but a guide: an address from the renderer is refused", async () => {
    const openExternal = vi.fn(async () => undefined);
    // A request the contract refuses, sent as it is.
    await expect(
      setUp(openExternal).invokeRaw(ipcContract.openGuide, "https://example.com"),
    ).rejects.toThrow(IPC_FAILED);
    expect(openExternal).not.toHaveBeenCalled();
  });

  it("answers false when the browser couldn't be opened", async () => {
    const { invoke } = setUp(async () => {
      throw new Error("no browser");
    });

    expect(await invoke(ipcContract.openGuide, "searchConsole")).toBe(false);
  });
});
