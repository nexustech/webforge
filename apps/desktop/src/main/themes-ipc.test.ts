import { DEFAULT_THEME } from "@webforge/model";
import { describe, expect, it, vi } from "vitest";
import { ipcContract } from "../shared/ipc-contract.js";
import {
  type ContractEntry,
  fakeIpc,
  TEST_APP_URL,
  trustedSender,
} from "./fake-ipc.test-helper.js";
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

/**
 * The handler of `entry`, called as from the app's page, or from another frame when `trusted` is
 * false. Any arguments, so the refusals of a request outside the contract can be shown (#1981).
 */
function invoker(themes: MyThemes, entry: ContractEntry, trusted = true) {
  const fake = fakeIpc();
  registerThemesHandlers(fake.ipc, trustedSender, themes);
  const senderUrl = trusted ? TEST_APP_URL : "https://elsewhere.example/";
  return (...args: unknown[]) => fake.invokeRaw(entry, { senderUrl }, ...args);
}

const mine = { ...DEFAULT_THEME, own: { id: "theme0000000000a", name: "Bakery" } };

describe("registerThemesHandlers (2.23)", () => {
  it("lists, keeps and removes the person's own themes", async () => {
    const themes = fakeThemes();
    expect(await invoker(themes, ipcContract.listThemes)()).toEqual([]);
    expect(await invoker(themes, ipcContract.keepTheme)(mine)).toBe("kept");
    expect(themes.keep).toHaveBeenCalledWith(mine);
    expect(await invoker(themes, ipcContract.removeTheme)("theme0000000000a")).toBeNull();
    expect(themes.remove).toHaveBeenCalledWith("theme0000000000a");
  });

  it("refuses a built-in theme, a theme that isn't one, and an untrusted renderer", async () => {
    const themes = fakeThemes();
    await expect(invoker(themes, ipcContract.keepTheme)(DEFAULT_THEME)).rejects.toThrow();
    await expect(
      invoker(themes, ipcContract.keepTheme)({ ...mine, scheme: "sepia" }),
    ).rejects.toThrow();
    await expect(invoker(themes, ipcContract.removeTheme)("../escape")).rejects.toThrow();
    await expect(invoker(themes, ipcContract.listThemes, false)()).rejects.toThrow();
    expect(themes.keep).not.toHaveBeenCalled();
    expect(themes.remove).not.toHaveBeenCalled();
  });
});
