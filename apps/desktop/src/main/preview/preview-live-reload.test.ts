import { describe, expect, it } from "vitest";
import { LIVE_RELOAD_SCRIPT } from "./preview-live-reload.js";

/**
 * The address the live reload script opens its event stream at, run on the page at `pathname`
 * with its tag's `attributes`: what the server reads to tell a page behind to reload (#2521).
 */
function streamOpened(
  pathname: string,
  attributes: Record<string, string>,
  navigation = "navigate",
): string[] {
  return runOn(pathname, attributes, navigation).opened;
}

/** The script run on that page, reached by `navigation`: what it opened, closed and reloaded. */
function runOn(pathname: string, attributes: Record<string, string>, navigation = "navigate") {
  const calls: string[] = [];
  const listeners = new Map<string, (event: { persisted: boolean }) => void>();
  const opened: string[] = [];
  class FakeEventSource {
    constructor(url: string) {
      opened.push(url);
    }
    addEventListener() {
      // No events in these tests.
    }
    close() {
      calls.push("close");
    }
  }
  const document = {
    currentScript: { getAttribute: (name: string) => attributes[name] ?? null },
    hidden: false,
    addEventListener() {
      // Never hidden in these tests.
    },
  };
  const performance = { getEntriesByType: () => [{ type: navigation }] };
  const window = {
    EventSource: FakeEventSource,
    performance,
    addEventListener: (name: string, listener: (event: { persisted: boolean }) => void) =>
      listeners.set(name, listener),
  };
  const location = { pathname, reload: () => calls.push("reload") };
  const names = ["document", "window", "location", "EventSource", "performance"];
  const run = new Function(...names, LIVE_RELOAD_SCRIPT);
  run(document, window, location, FakeEventSource, performance);
  return {
    opened,
    calls,
    shown: (persisted: boolean) => listeners.get("pageshow")?.({ persisted }),
  };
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

  it("says when the person came Back to its page, and asks afresh for one brought back whole (#2531)", () => {
    const attributes = { "data-base": "/b/", "data-version": "7" };
    expect(streamOpened("/b/", attributes, "back_forward")).toEqual([
      "/b/__webforge/events?page=index.html&v=7&back=1",
    ]);

    const { calls, shown } = runOn("/b/", attributes);
    shown(false);
    expect(calls).toEqual([]);
    shown(true);
    expect(calls).toEqual(["close", "reload"]);
  });

  it("does nothing without its base", () => {
    expect(streamOpened("/b/index.html", { "data-version": "3" })).toEqual([]);
  });
});
