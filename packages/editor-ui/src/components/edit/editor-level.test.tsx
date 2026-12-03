// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { EditorLevelProvider, useEditorLevel } from "./editor-level.js";

afterEach(cleanup);

/** A field renderer's view of the level. */
function Probe() {
  return <p>{useEditorLevel()}</p>;
}

describe("useEditorLevel (#1832)", () => {
  it("is Simple without a provider", () => {
    render(<Probe />);

    expect(screen.getByText("simple")).toBeDefined();
  });

  it("reads the provider's level, and follows it when the preference changes", () => {
    const { rerender } = render(
      <EditorLevelProvider level="advanced">
        <Probe />
      </EditorLevelProvider>,
    );
    expect(screen.getByText("advanced")).toBeDefined();

    rerender(
      <EditorLevelProvider level="simple">
        <Probe />
      </EditorLevelProvider>,
    );
    expect(screen.getByText("simple")).toBeDefined();
  });
});
