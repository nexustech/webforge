import { DEFAULT_THEME } from "@webforge/model";
import { describe, expect, it, vi } from "vitest";
import { ipcContract } from "../shared/ipc-contract.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { IPC_FAILED } from "./ipc.js";
import type { MyThemes } from "./my-themes.js";
import { registerThemesHandlers } from "./themes-ipc.js";

/** My themes as a fake that records what it's asked. */
function fakeThemes(): MyThemes {
  return {
    list: vi.fn(() => Promise.resolve([])),
    keep: vi.fn(() => Promise.resolve("kept" as const)),
    remove: vi.fn(() => Promise.resolve()),
    idle: vi.fn(() => Promise.resolve()),
  };
}

/** My themes' calls, registered as the app registers them, on `themes` (#1981). */
function setUp(themes: MyThemes) {
  const fake = fakeIpc();
  registerThemesHandlers(fake.ipc, trustedSender, themes);
  return fake;
}

const mine = { ...DEFAULT_THEME, own: { id: "theme0000000000a", name: "Bakery" } };

describe("registerThemesHandlers (2.23)", () => {
  it("lists, keeps and removes the person's own themes", async () => {
    const themes = fakeThemes();
    const fake = setUp(themes);
    expect(await fake.invoke(ipcContract.listThemes)).toEqual([]);
    expect(await fake.invoke(ipcContract.keepTheme, mine)).toBe("kept");
    expect(themes.keep).toHaveBeenCalledWith(mine);
    expect(await fake.invoke(ipcContract.removeTheme, "theme0000000000a")).toBeNull();
    expect(themes.remove).toHaveBeenCalledWith("theme0000000000a");
  });

  it("refuses a built-in theme, a theme that isn't one, and an untrusted renderer", async () => {
    const themes = fakeThemes();
    const fake = setUp(themes);
    // Each refused by the contract or the sender check, before My themes is asked.
    await expect(fake.invokeRaw(ipcContract.keepTheme, DEFAULT_THEME)).rejects.toThrow(IPC_FAILED);
    await expect(
      fake.invokeRaw(ipcContract.keepTheme, { ...mine, scheme: "sepia" }),
    ).rejects.toThrow(IPC_FAILED);
    await expect(fake.invokeRaw(ipcContract.removeTheme, "../escape")).rejects.toThrow(IPC_FAILED);
    await expect(
      fake.invokeFrom("https://elsewhere.example/", ipcContract.listThemes),
    ).rejects.toThrow(IPC_FAILED);
    expect(themes.keep).not.toHaveBeenCalled();
    expect(themes.remove).not.toHaveBeenCalled();
  });
});
