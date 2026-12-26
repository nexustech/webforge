// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { testSite } from "@webforge/model/testing";
import { Profiler, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Gesture } from "../editor/editor-session.js";
import { createErrorRetry, MIN_WAIT_MS } from "../editor/error-retry.js";
import { useDocument, useUi } from "../editor/use-document.js";
import { sessionWith } from "../testing/fixtures.js";
import { PanelErrorBoundary } from "./PanelErrorBoundary.js";
import { PanelRetryContext } from "./RetryingError.js";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const site = () =>
  testSite([
    { type: "Heading", props: { id: "bad", text: "Bad" } },
    { type: "Heading", props: { id: "good", text: "Good" } },
  ]);

/** A panel over a site that fails while `fails` says so of the element chosen and the site's name. */
function setUp(fails: (nodeId: string | null, name: string) => boolean, inPanel = () => {}) {
  const session = sessionWith(site());
  const reports = vi.fn();
  const drawings = vi.fn();
  function Panel() {
    const nodeId = useUi(session, (ui) => ui.nodeId);
    const name = useDocument(session, (doc) => doc.settings.general.name);
    inPanel();
    if (fails(nodeId, name)) throw new Error("A broken panel");
    return <p>Shows {nodeId}</p>;
  }
  const { unmount } = render(
    <PanelRetryContext value={() => createErrorRetry(session, "panel")}>
      <Profiler id="panel" onRender={drawings}>
        <PanelErrorBoundary>
          <Panel />
        </PanelErrorBoundary>
      </Profiler>
    </PanelRetryContext>,
    { onCaughtError: reports },
  );
  const rename = (name: string) =>
    act(() =>
      session.edit("props", "Renamed", (draft) => {
        draft.settings.general.name = name;
      }),
    );
  return { session, reports, drawings, rename, unmount };
}
const failed = () => screen.queryByRole("alert") !== null;
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("a panel that fails to draw (#2870)", () => {
  it("shows itself for another element, and its message again for the one that fails", async () => {
    const { session } = setUp((nodeId) => nodeId === "bad");
    // Each choice is a turn of its own, as a person's are.
    const choose = (id: string | null) => act(async () => session.select(id));
    await choose("bad");
    expect(failed()).toBe(true);
    await choose("good");
    expect(screen.getByText("Shows good")).toBeTruthy();
    await choose("bad");
    expect(failed()).toBe(true);
    await choose(null);
    expect(failed()).toBe(false);
  });

  it("fails once for each try, two for a burst of typing, then waits", async () => {
    const { reports, rename } = setUp(() => true);
    expect(reports).toHaveBeenCalledTimes(1);
    for (const name of ["R", "Ro", "Ros", "Rosa"]) {
      rename(name);
      await pass(100);
    }
    expect(reports).toHaveBeenCalledTimes(2);
    await pass(60_000);
    expect(reports).toHaveBeenCalledTimes(3);
    expect(failed()).toBe(true);
  });

  it("tries nothing once it has gone, its tab changed or its column folded, with a try waiting", async () => {
    const { reports, rename, unmount } = setUp(() => true);
    rename("R");
    rename("Ro");
    unmount();
    await pass(60_000);
    expect(reports).toHaveBeenCalledTimes(2);
  });

  it("tries again once a drag it breaks in is cancelled, without looping", async () => {
    let gesture: Gesture | undefined;
    const { session, reports } = setUp(
      (_nodeId, name) => name === "Dragged",
      () => {
        // As the Edit panel ends a drag under way when it goes.
        useEffect(
          () => () => {
            if (gesture?.active === true) gesture.cancel();
          },
          [],
        );
      },
    );
    act(() => {
      gesture = session.begin("props", "Dragged");
      gesture.update((draft) => {
        draft.settings.general.name = "Dragged";
      });
    });
    await pass(MIN_WAIT_MS * 2);
    expect(failed()).toBe(false);
    expect(reports).toHaveBeenCalledTimes(1);
    expect(session.history.entries()).toHaveLength(0);
  });

  it("draws a panel that's fine no more than what it follows asks", () => {
    const { session, drawings } = setUp(() => false);
    drawings.mockClear();
    act(() => session.select("good"));
    expect(drawings).toHaveBeenCalledTimes(1);
    act(() => session.setViewport("mobile"));
    act(() =>
      session.edit("props", "Edited", (draft) => {
        draft.settings.general.language = "fr";
      }),
    );
    expect(drawings).toHaveBeenCalledTimes(1);
  });
});
