import { describe, expect, it, vi } from "vitest";
import { loggedLines } from "./log-capture.test-helper.js";
import { tellPage, watchPage } from "./window-pages.js";
import { fakePageWindow } from "./window-pages.test-helper.js";

/** A window watched as the editor's window watches its own, and what it tells. */
function watched(options?: Parameters<typeof fakePageWindow>[0]) {
  const page = fakePageWindow(options);
  const loading = vi.fn();
  const gone = vi.fn();
  watchPage(page.window, { loading, gone });
  return { page, loading, gone };
}

describe("watchPage (#2671, #2682)", () => {
  it("tells of a reload or a new page, not a frame's load or a move within the page", () => {
    const { page, loading } = watched();
    page.navigate({ isMainFrame: false, isSameDocument: false });
    page.navigate({ isMainFrame: true, isSameDocument: true });
    expect(loading).not.toHaveBeenCalled();
    page.navigate();
    expect(loading).toHaveBeenCalledTimes(1);
  });

  it("tells nothing of a page that isn't the app's, which the window never loads (PR 2681's review)", () => {
    const { page, loading } = watched();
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

  it("tells of a window's first page, or a reload after its renderer has gone: none shown yet", () => {
    const { page, loading } = watched({ shows: "" });
    page.navigate();
    expect(loading).toHaveBeenCalledTimes(1);
  });

  it("tells of a window closed or a renderer gone", () => {
    const { page, gone } = watched();
    page.fire("destroyed");
    page.fire("render-process-gone");
    expect(gone).toHaveBeenCalledTimes(2);
  });
});

describe("tellPage (#2682)", () => {
  it("tells each listener in order, logs one that throws by the event, and still tells the rest", () => {
    const told: string[] = [];
    const lines = loggedLines();
    tellPage(
      [
        { loading: () => told.push("first") },
        {
          loading: () => {
            throw Object.assign(new Error("EIO: C:\\Sites\\Bakery"), { code: "EIO" });
          },
        },
        { gone: () => told.push("not this one") },
        { loading: () => told.push("last") },
      ],
      "loading",
    );
    expect(told).toEqual(["first", "last"]);
    // By the event and the error's code only, as every failure main logs.
    expect(lines).toEqual([
      "Webforge could not act on the editor's page: loading (code=Error EIO)",
    ]);
  });
});
