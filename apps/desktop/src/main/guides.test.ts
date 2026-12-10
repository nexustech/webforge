import { describe, expect, it, vi } from "vitest";
import { type IpcRequest, ipcContract } from "../shared/ipc-contract.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { GUIDE_ADDRESSES, registerGuideHandlers } from "./guides.js";
import { IPC_FAILED } from "./ipc.js";

/** The guides' call, registered as the app registers it (#1981). */
function setUp(openExternal: (url: string) => Promise<void>) {
  const fake = fakeIpc();
  registerGuideHandlers(fake.ipc, trustedSender, openExternal);
  return fake;
}

/** The guides' call from the app's page, typed by the contract. */
function invoker(openExternal: (url: string) => Promise<void>) {
  const fake = setUp(openExternal);
  return (...args: IpcRequest<"openGuide">) => fake.invoke(ipcContract.openGuide, ...args);
}

describe("registerGuideHandlers (3.17)", () => {
  it("opens each guide's own page, on Google's https site", async () => {
    const openExternal = vi.fn(async () => undefined);
    const invoke = invoker(openExternal);

    expect(await invoke("businessProfile")).toBe(true);
    expect(await invoke("searchConsole")).toBe(true);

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
    expect(await invoker(openExternal)("openRouterCredits")).toBe(true);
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
    const invoke = invoker(async () => {
      throw new Error("no browser");
    });

    expect(await invoke("searchConsole")).toBe(false);
  });
});
