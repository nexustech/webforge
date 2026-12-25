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

/**
 * The script run on that page, reached by `navigation`, in a tab that keeps `kept` (none: a browser
 * that keeps nothing): what it opened, closed, reloaded and went to.
 */
function runOn(
  pathname: string,
  attributes: Record<string, string>,
  navigation = "navigate",
  kept?: Map<string, string>,
) {
  const calls: string[] = [];
  const listeners = new Map<string, (event: { persisted: boolean }) => void>();
  const events = new Map<string, (event: { data: string }) => void>();
  let hiddenChanged = () => undefined as undefined;
  const opened: string[] = [];
  class FakeEventSource {
    constructor(url: string) {
      opened.push(url);
    }
    addEventListener(name: string, listener: (event: { data: string }) => void) {
      events.set(name, listener);
    }
    close() {
      calls.push("close");
    }
  }
  const document = {
    currentScript: { getAttribute: (name: string) => attributes[name] ?? null },
    hidden: false,
    addEventListener: (_name: string, listener: () => undefined) => {
      hiddenChanged = listener;
    },
  };
  const performance = { getEntriesByType: () => [{ type: navigation }] };
  const window = {
    EventSource: FakeEventSource,
    performance,
    ...(kept === undefined
      ? {}
      : {
          sessionStorage: {
            getItem: (key: string) => kept.get(key) ?? null,
            setItem: (key: string, value: string) => kept.set(key, value),
          },
        }),
    addEventListener: (name: string, listener: (event: { persisted: boolean }) => void) =>
      listeners.set(name, listener),
  };
  const location = {
    pathname,
    reload: () => calls.push("reload"),
    set href(url: string) {
      calls.push(url);
    },
  };
  const names = ["document", "window", "location", "EventSource", "performance"];
  const run = new Function(...names, LIVE_RELOAD_SCRIPT);
  run(document, window, location, FakeEventSource, performance);
  return {
    opened,
    calls,
    shown: (persisted: boolean) => listeners.get("pageshow")?.({ persisted }),
    /** The server's event `name`. */
    tell: (name: string, data: unknown = {}) => events.get(name)?.({ data: JSON.stringify(data) }),
    /** The tab hidden, or shown again. */
    hide: (hidden: boolean) => {
      document.hidden = hidden;
      hiddenChanged();
    },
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

  it("keeps its page while the preview is stopped, then goes where the editor is (#2859)", () => {
    const attributes = { "data-base": "/b/", "data-version": "7" };
    const reload = { pages: [], all: true };
    const moved = runOn("/b/", attributes);
    moved.tell("stopped");
    moved.tell("reload", reload);
    moved.tell("show", { page: "team.html" });
    moved.tell("show", { page: "about.html" });
    expect(moved.calls).toEqual([]);
    moved.tell("works");
    expect(moved.calls).toEqual(["/b/about.html"]);
    moved.tell("works");
    expect(moved.calls).toHaveLength(1);

    // Back at its own page before it could go: only what changed there is left to do.
    const back = runOn("/b/", attributes);
    back.tell("stopped");
    back.tell("show", { page: "about.html" });
    back.tell("show", { page: "index.html" });
    back.tell("works");
    expect(back.calls).toEqual([]);
    back.tell("reload", reload);
    expect(back.calls).toEqual(["reload"]);
  });

  it("keeps a hidden tab's page too, when the preview stops before it's shown again (#2859)", () => {
    const { calls, tell, hide } = runOn("/b/", { "data-base": "/b/" });
    hide(true);
    tell("show", { page: "about.html" });
    tell("stopped");
    hide(false);
    expect(calls).toEqual([]);
    hide(true);
    tell("works");
    expect(calls).toEqual([]);
    hide(false);
    expect(calls).toEqual(["/b/about.html"]);
  });

  it("names its tab the same on every page, and another tab otherwise (#2859)", () => {
    const attributes = { "data-base": "/b/", "data-version": "7" };
    const tabOf = (kept: Map<string, string>) =>
      new URL(
        runOn("/b/", attributes, "navigate", kept).opened[0] ?? "",
        "http://x",
      ).searchParams.get("tab");
    const one = new Map<string, string>();
    expect(tabOf(one)).toMatch(/^[0-9a-z]{10,40}$/);
    expect(tabOf(one)).toBe(tabOf(one));
    expect(tabOf(new Map())).not.toBe(tabOf(one));
  });

  it("does nothing without its base", () => {
    expect(streamOpened("/b/index.html", { "data-version": "3" })).toEqual([]);
  });
});
