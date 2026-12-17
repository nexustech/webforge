// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LOADING_DELAY_MS } from "@webforge/editor-ui";
import { createFakeEngine } from "@webforge/test-utils/renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CANVAS_COVER_TIMEOUT_MS, CanvasCover } from "./CanvasCover.js";
import { createSiteCssStatus } from "./site-css.js";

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
    const { container } = render(<CanvasCover engine={engine} status={createSiteCssStatus()} />);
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
    const shown = render(<CanvasCover engine={first} status={createSiteCssStatus()} />);
    expect(cover(shown.container)).toBeNull();

    shown.rerender(
      <CanvasCover engine={createFakeEngine({ unstyled: true })} status={createSiteCssStatus()} />,
    );
    expect(cover(shown.container)).not.toBeNull();
  });

  it("shows the page anyway when the styles never come, and logs it", () => {
    vi.useFakeTimers();
    const { container } = render(
      <CanvasCover engine={createFakeEngine({ unstyled: true })} status={createSiteCssStatus()} />,
    );
    act(() => vi.advanceTimersByTime(CANVAS_COVER_TIMEOUT_MS - 1));
    expect(cover(container)).not.toBeNull();

    act(() => vi.advanceTimersByTime(1));
    expect(cover(container)).toBeNull();
    expect(failures).toHaveBeenCalledWith("canvas.styles", expect.any(Error));
  });

  it("covers the canvas again once its styles have failed for good, saying so, with Try Again (#2595)", () => {
    vi.useFakeTimers();
    const status = createSiteCssStatus();
    const retried = vi.fn();
    status.connect(retried);
    const { container } = render(
      <CanvasCover engine={createFakeEngine({ unstyled: true })} status={status} />,
    );
    // The cover has given up waiting, as it does when the styles are slow (above).
    act(() => vi.advanceTimersByTime(CANVAS_COVER_TIMEOUT_MS));
    expect(cover(container)).toBeNull();

    act(() => status.failed.setState(true, true));
    expect(cover(container)).not.toBeNull();
    expect(screen.getByRole("alert").textContent).toContain(
      "This page couldn't be shown with its theme, but your work is saved.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Try Again" }));
    expect(retried).toHaveBeenCalledOnce();

    // The styles a later try brings take it away.
    act(() => status.failed.setState(false, true));
    expect(cover(container)).toBeNull();
  });

  it("covers the canvas before it has an engine", () => {
    const { container } = render(<CanvasCover engine={null} status={createSiteCssStatus()} />);
    expect(cover(container)).not.toBeNull();
  });
});
