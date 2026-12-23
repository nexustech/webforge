import { describe, expect, it, vi } from "vitest";
import { helpChannels } from "../../shared/ipc/help.js";
import { callsOf, createCallEntry, createListen } from "./call.js";
import { fakeSubscribe } from "./call.test-helper.js";
import { helpWindowApi } from "./help.js";

describe("the help APIs (5.4b)", () => {
  it("opens Help from the editor, and a web page from the Help window, each on its channel", async () => {
    const invoke = vi.fn(async () => true);
    const call = createCallEntry(invoke);
    expect(await callsOf(call, helpChannels).open({ page: "export", anchor: "options" })).toBe(
      true,
    );
    expect(
      await helpWindowApi(call, createListen(vi.fn(), vi.fn())).openExternal(
        "https://www.example.org/",
      ),
    ).toBe(true);
    expect(invoke.mock.calls).toEqual([
      ["help:open", { page: "export", anchor: "options" }],
      ["help:open-external", "https://www.example.org/"],
    ]);
  });

  it("passes on only the pages and looks main sends as they should be", () => {
    const { subscribe, listeners } = fakeSubscribe();
    const api = helpWindowApi(createCallEntry(vi.fn()), createListen(subscribe, vi.fn()));
    const shown = vi.fn();
    const themed = vi.fn();
    const stopShowing = api.onShow(shown);
    api.onTheme(themed);

    listeners.get("help:show")?.({ page: "site-check", anchor: "tips" });
    listeners.get("help:show")?.({ page: "../../secrets" });
    listeners.get("help:theme")?.("light");
    listeners.get("help:theme")?.("purple");

    expect(shown.mock.calls).toEqual([[{ page: "site-check", anchor: "tips" }]]);
    expect(themed.mock.calls).toEqual([["light"]]);
    stopShowing();
    expect(listeners.has("help:show")).toBe(false);
  });
});
