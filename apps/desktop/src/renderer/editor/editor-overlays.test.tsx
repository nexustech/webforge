// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { createFakeEngine } from "@webforge/test-utils/renderer";
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { sessionWith } from "../testing/fixtures.js";
import {
  createEditorOverlays,
  type EditorOverlayProps,
  EditorOverlays,
} from "./editor-overlays.js";

afterEach(cleanup);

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
