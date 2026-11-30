// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { LOADING_DELAY_MS } from "@webforge/editor-ui";
import { createFakeEngine } from "@webforge/test-utils/renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CANVAS_COVER_TIMEOUT_MS, CanvasCover } from "./CanvasCover.js";

const failures = vi.hoisted(() => vi.fn());
vi.mock("../log.js", () => ({ reportFailure: failures }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  failures.mockClear();
});

/** The cover over the canvas, if it's up. */
const cover = (container: HTMLElement) => container.querySelector(".editor__canvas-cover");

describe("the canvas's cover (#1013)", () => {
  it("says the site is opening after the editor's one delay, until the canvas shows it styled (#1167, #1745)", () => {
    vi.useFakeTimers();
    const engine = createFakeEngine({ unstyled: true });
    const { container } = render(<CanvasCover engine={engine} />);
    // Covered at once, but plain: a site that draws sooner shows no message flashing past.
    expect(container.querySelector(".editor__canvas-cover")).not.toBeNull();
    // The status is there from the start, empty, so the words are read out when they come.
    expect(screen.getByRole("status").textContent).toBe("");
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(screen.getByRole("status").textContent).toBe("Opening your site…");

    act(() => engine.showStyled());
    expect(container.querySelector(".editor__canvas-cover")).toBeNull();
  });

  it("covers a canvas started again, and none already styled", () => {
    const first = createFakeEngine();
    const shown = render(<CanvasCover engine={first} />);
    expect(cover(shown.container)).toBeNull();

    shown.rerender(<CanvasCover engine={createFakeEngine({ unstyled: true })} />);
    expect(cover(shown.container)).not.toBeNull();
  });

  it("shows the page anyway when the styles never come, and logs it", () => {
    vi.useFakeTimers();
    const { container } = render(<CanvasCover engine={createFakeEngine({ unstyled: true })} />);
    act(() => vi.advanceTimersByTime(CANVAS_COVER_TIMEOUT_MS - 1));
    expect(cover(container)).not.toBeNull();

    act(() => vi.advanceTimersByTime(1));
    expect(cover(container)).toBeNull();
    expect(failures).toHaveBeenCalledWith("canvas.styles", expect.any(Error));
  });

  it("covers the canvas before it has an engine", () => {
    const { container } = render(<CanvasCover engine={null} />);
    expect(cover(container)).not.toBeNull();
  });
});
