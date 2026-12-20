import { describe, expect, it, vi } from "vitest";
import { pageWatcher } from "./window-pages.js";
import { fakePageWindow } from "./window-pages.test-helper.js";

describe("pageWatcher (#2671)", () => {
  it("tells of a reload or a new page, not a frame's load or a move within the page", () => {
    const loading = vi.fn();
    const page = fakePageWindow();
    pageWatcher({ loading })(page.window);
    page.navigate({ isMainFrame: false, isSameDocument: false });
    page.navigate({ isMainFrame: true, isSameDocument: true });
    expect(loading).not.toHaveBeenCalled();
    page.navigate();
    expect(loading).toHaveBeenCalledTimes(1);
  });

  it("tells nothing of a page that isn't the app's, which the window never loads (PR 2681's review)", () => {
    const loading = vi.fn();
    const page = fakePageWindow();
    pageWatcher({ loading })(page.window);
    // A stray link to an outside address, another of the scheme's files: `hardenWebContents`
    // stops each, and the page stays as it was.
    page.navigate({ url: "file:///C:/Users/someone/Pictures/shop.jpg" });
    page.navigate({ url: "https://example.com/" });
    page.navigate({ url: "webforge-app://editor/help.html" });
    expect(loading).not.toHaveBeenCalled();
    // The same page again, its address's query aside: a reload.
    page.navigate({ url: "webforge-app://editor/index.html?theme=light" });
    expect(loading).toHaveBeenCalledTimes(1);
  });

  it("tells of a reload with no page shown, as after a renderer has gone (PR 2681's review)", () => {
    const loading = vi.fn();
    const page = fakePageWindow({ shows: "" });
    pageWatcher({ loading })(page.window);
    page.navigate();
    expect(loading).toHaveBeenCalledTimes(1);
  });

  it("tells of a window closed or a renderer gone", () => {
    const gone = vi.fn();
    const page = fakePageWindow();
    pageWatcher({ gone })(page.window);
    page.fire("destroyed");
    page.fire("render-process-gone");
    expect(gone).toHaveBeenCalledTimes(2);
  });

  it("listens only to the events it's given", () => {
    const page = fakePageWindow();
    pageWatcher({ loading: vi.fn() })(page.window);
    expect([...page.listeners.keys()]).toEqual(["did-start-navigation"]);
  });

  it("hooks each window once, and each watcher hooks it for itself", () => {
    const first = vi.fn();
    const second = vi.fn();
    const page = fakePageWindow();
    const watchFirst = pageWatcher({ loading: first, gone: first });
    const watchSecond = pageWatcher({ loading: second });
    watchFirst(page.window);
    watchFirst(page.window);
    watchSecond(page.window);
    watchFirst(undefined);
    page.navigate();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    // A new window, as after a hand-off with none open, is watched too.
    const next = fakePageWindow();
    watchFirst(next.window);
    next.fire("destroyed");
    expect(first).toHaveBeenCalledTimes(2);
  });
});
