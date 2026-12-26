// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { testNode, testSite } from "@webforge/model/testing";
import { type ComponentType, Profiler, type ReactNode, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Gesture } from "../editor/editor-session.js";
import { MIN_WAIT_MS } from "../editor/error-retry.js";
import { useDocument, useUi } from "../editor/use-document.js";
import { sessionWith } from "../testing/fixtures.js";
import { CanvasErrorBoundary } from "./CanvasErrorBoundary.js";
import { PanelErrorBoundary } from "./PanelErrorBoundary.js";
import { RetrySessionContext } from "./RetryingBoundary.js";

/** Lets React's own tasks run, which the made-up clock doesn't hold. */
const task = globalThis.setImmediate;
const tasks = async () => {
  for (let turn = 0; turn < 5; turn += 1) await new Promise<void>((resolve) => task(resolve));
};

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
    testNode("Heading", "bad", { text: "Bad" }),
    testNode("Heading", "good", { text: "Good" }),
  ]);

/** A panel over a site that fails while `fails` says so of the element chosen and the site's name. */
function setUp(
  fails: (nodeId: string | null, name: string) => boolean,
  inPanel = () => {},
  Boundary: ComponentType<{ readonly children: ReactNode }> = PanelErrorBoundary,
) {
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
    <RetrySessionContext value={session}>
      <Profiler id="panel" onRender={drawings}>
        <Boundary>
          <Panel />
        </Boundary>
      </Profiler>
    </RetrySessionContext>,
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
    // A person's choices, each with the time to see what it showed.
    const choose = async (id: string | null) => {
      act(() => session.select(id));
      await pass(MIN_WAIT_MS);
    };
    await choose("bad");
    expect(failed()).toBe(true);
    await choose("good");
    expect(screen.getByText("Shows good")).toBeTruthy();
    await choose("bad");
    expect(failed()).toBe(true);
    await choose(null);
    expect(failed()).toBe(false);
  });

  it("goes the same way round the canvas and its toolbars, in the window (#2841)", async () => {
    const { session, rename } = setUp(
      (_id, name) => name === "Bad",
      undefined,
      CanvasErrorBoundary,
    );
    rename("Bad");
    expect(failed()).toBe(true);
    await act(async () => session.history.undo());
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

  it("waits as well for a panel that fails in an effect, changed outside an event", async () => {
    const { session, reports } = setUp(
      () => false,
      () => {
        useEffect(() => {
          throw new Error("A broken effect");
        });
      },
    );
    expect(reports).toHaveBeenCalledTimes(1);
    // As an AI app's edits come: React draws, and runs effects, in tasks of its own.
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
    try {
      for (let edit = 0; edit < 20; edit += 1) {
        session.edit("props", "Renamed", (draft) => {
          draft.settings.general.name = `Name ${edit}`;
        });
        await tasks();
        await vi.advanceTimersByTimeAsync(60);
        await tasks();
      }
      expect(reports).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(60_000);
      await tasks();
      expect(reports).toHaveBeenCalledTimes(3);
    } finally {
      vi.unstubAllGlobals();
    }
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
