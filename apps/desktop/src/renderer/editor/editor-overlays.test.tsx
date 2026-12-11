// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createFakeEngine } from "@webforge/test-utils/renderer";
import { act, useEffect, useLayoutEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDialogRequest } from "../shell/dialog-request.js";
import { sessionWith } from "../testing/fixtures.js";
import {
  createEditorOverlays,
  type EditorOverlayProps,
  EditorOverlays,
} from "./editor-overlays.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** An overlay that says what it was drawn with. */
const named =
  (name: string) =>
  ({ engine, session }: EditorOverlayProps) => (
    <p>
      {name}: {engine === null ? "no engine" : "engine"},{" "}
      {session.history === undefined ? "" : "session"}
    </p>
  );

describe("the editor's overlays (#2006)", () => {
  it("draws each registered overlay once, in order, with the engine and the session", () => {
    const registry = createEditorOverlays();
    const session = sessionWith();
    const remove = registry.register({ id: "menu", component: named("Menu") });
    registry.register({ id: "link", component: named("Link") });
    const { rerender } = render(
      <EditorOverlays registry={registry} engine={null} session={session} />,
    );

    expect(screen.getAllByRole("paragraph").map((each) => each.textContent)).toEqual([
      "Menu: no engine, session",
      "Link: no engine, session",
    ]);

    rerender(<EditorOverlays registry={registry} engine={createFakeEngine()} session={session} />);
    expect(screen.getByText("Menu: engine, session")).toBeTruthy();

    act(() => remove());
    expect(screen.getAllByRole("paragraph").map((each) => each.textContent)).toEqual([
      "Link: engine, session",
    ]);
  });

  it("refuses a second overlay with an id that's registered", () => {
    const registry = createEditorOverlays();
    registry.register({ id: "menu", component: named("Menu") });

    expect(() => registry.register({ id: "menu", component: named("Other") })).toThrow(
      'The overlay "menu" is already registered',
    );
  });
});

describe("an overlay's error (#2007)", () => {
  /** Each overlay that throws: one whose state is its area's, beside one that keeps working. */
  function setUp() {
    // React says what it caught; the window's root reports it in the app.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const renaming = createDialogRequest<string>();
    let broken = true;
    function Rename() {
      const asked = renaming.useOpen();
      if (asked !== null && broken) throw new Error("An overlay's mistake");
      return asked === null ? null : <p>Renaming {asked.value}</p>;
    }
    const close = vi.fn(renaming.close);
    const registry = createEditorOverlays();
    registry.register({ id: "rename", component: Rename, close });
    registry.register({ id: "link", component: named("Link") });
    render(<EditorOverlays registry={registry} engine={null} session={sessionWith()} />);
    return {
      renaming,
      close,
      mend: () => {
        broken = false;
      },
      user: userEvent.setup({ delay: null }),
    };
  }

  it("says so in its place, the others still drawn; closing it closes the overlay", async () => {
    const { renaming, close, user } = setUp();
    act(() => renaming.open("Heading"));

    expect(screen.getByRole("alert").textContent).toContain("Something went wrong");
    expect(screen.getByText("Link: no engine, session")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(close).toHaveBeenCalledOnce();
    expect(renaming.current()).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("opens normally after its error, once mended", async () => {
    const { renaming, mend, user } = setUp();
    act(() => renaming.open("Heading"));
    await user.click(screen.getByRole("button", { name: "Close" }));

    mend();
    act(() => renaming.open("Button"));
    expect(screen.getByText("Renaming Button")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("draws an overlay that keeps its state in itself anew, closed, once its message is closed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let throws = true;
    function Local() {
      if (throws) throw new Error("An overlay's mistake");
      return <p>Local, closed</p>;
    }
    const registry = createEditorOverlays();
    registry.register({ id: "local", component: Local });
    render(<EditorOverlays registry={registry} engine={null} session={sessionWith()} />);
    expect(screen.getByRole("alert")).toBeTruthy();

    throws = false;
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByText("Local, closed")).toBeTruthy();
  });

  it("gives up on an overlay that fails however it's drawn, once its message is closed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    function Broken(): never {
      throw new Error("An overlay's mistake");
    }
    const registry = createEditorOverlays();
    registry.register({ id: "broken", component: Broken, close: vi.fn() });
    registry.register({ id: "link", component: named("Link") });
    render(<EditorOverlays registry={registry} engine={null} session={sessionWith()} />);
    expect(screen.getByRole("alert")).toBeTruthy();

    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: "Close" }));
    // Not back at once, the editor out of reach behind it.
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Link: no engine, session")).toBeTruthy();
  });

  for (const [where, useHook] of [
    ["effect", useEffect],
    ["layout effect", useLayoutEffect],
  ] as const) {
    it(`gives up on an overlay whose ${where} fails each time it's drawn, once its message is closed`, async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      function Broken() {
        useHook(() => {
          throw new Error("An overlay's mistake");
        });
        return null;
      }
      const registry = createEditorOverlays();
      registry.register({ id: "broken", component: Broken, close: vi.fn() });
      registry.register({ id: "link", component: named("Link") });
      render(<EditorOverlays registry={registry} engine={null} session={sessionWith()} />);
      expect(screen.getByRole("alert")).toBeTruthy();

      await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: "Close" }));
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByText("Link: no engine, session")).toBeTruthy();
    });
  }
});
