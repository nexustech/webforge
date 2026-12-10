// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { createFakeEngine } from "@webforge/test-utils/renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sessionWith } from "../testing/fixtures.js";
import { CanvasElementMenu } from "./CanvasElementMenu.js";
import type { ElementMenuProps } from "./ElementMenu.js";

/** What the canvas's menu was last drawn with. */
const drawn = vi.hoisted(() => ({ props: [] as ElementMenuProps[] }));

vi.mock("./ElementMenu.js", () => ({
  ElementMenu: (props: ElementMenuProps) => {
    drawn.props.push(props);
    return null;
  },
}));

afterEach(() => {
  cleanup();
  drawn.props = [];
});

describe("CanvasElementMenu (#2251)", () => {
  it("keeps Rename as it was opened while the menu closes, so its fade draws no new reason", () => {
    const session = sessionWith();
    const engine = createFakeEngine();
    render(
      <CanvasElementMenu
        engine={engine}
        session={session}
        renaming={null}
        onRenamingChange={vi.fn()}
      />,
    );

    // The shared Header's element: no Rename here, saying Layers renames it.
    act(() => engine.rightClick({ nodeId: "header", x: 0, y: 0 }));
    const open = drawn.props.at(-1);
    expect(open?.at).not.toBeNull();
    expect(open?.onRename).toBeUndefined();
    expect(open?.renameReason).toBe("Part of the shared Header: rename it in Layers.");

    act(() => open?.onClose());
    const closing = drawn.props.at(-1);
    expect(closing?.at).toBeNull();
    expect(closing?.renameReason).toBe(open?.renameReason);

    // A heading on the page: Rename on, and still on as the menu closes.
    act(() => engine.rightClick({ nodeId: "heading-1", x: 0, y: 0 }));
    expect(drawn.props.at(-1)?.onRename).toBeTypeOf("function");
    act(() => drawn.props.at(-1)?.onClose());
    expect(drawn.props.at(-1)?.onRename).toBeTypeOf("function");
  });
});
