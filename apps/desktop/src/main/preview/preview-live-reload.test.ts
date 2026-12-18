import { describe, expect, it } from "vitest";
import { LIVE_RELOAD_SCRIPT } from "./preview-live-reload.js";

/**
 * The address the live reload script opens its event stream at, run on the page at `pathname`
 * with its tag's `attributes`: what the server reads to tell a page behind to reload (#2521).
 */
function streamOpened(pathname: string, attributes: Record<string, string>): string[] {
  const opened: string[] = [];
  class FakeEventSource {
    constructor(url: string) {
      opened.push(url);
    }
    addEventListener() {
      // No events in these tests.
    }
  }
  const document = {
    currentScript: { getAttribute: (name: string) => attributes[name] ?? null },
    hidden: false,
    addEventListener() {
      // Never hidden in these tests.
    },
  };
  const run = new Function("document", "window", "location", "EventSource", LIVE_RELOAD_SCRIPT);
  run(document, { EventSource: FakeEventSource }, { pathname }, FakeEventSource);
  return opened;
}

describe("the live reload script (3.2)", () => {
  it("connects with its page and the version it was served at (#2521)", () => {
    expect(
      streamOpened("/b/services/about%20us.html", { "data-base": "/b/", "data-version": "42" }),
    ).toEqual(["/b/__webforge/events?page=services%2Fabout%20us.html&v=42"]);
    // A folder's page is its index.html, as the server serves it.
    expect(streamOpened("/b/", { "data-base": "/b/", "data-version": "7" })).toEqual([
      "/b/__webforge/events?page=index.html&v=7",
    ]);
  });

  it("connects as version 0 when its tag has none, so a page of unknown age reloads once (#2521)", () => {
    expect(streamOpened("/b/index.html", { "data-base": "/b/" })).toEqual([
      "/b/__webforge/events?page=index.html&v=0",
    ]);
  });

  it("does nothing without its base", () => {
    expect(streamOpened("/b/index.html", { "data-version": "3" })).toEqual([]);
  });
});
