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

  it("says the styles failed when they haven't come in time, never showing the page unstyled, and logs it (#2595)", () => {
    vi.useFakeTimers();
    const engine = createFakeEngine({ unstyled: true });
    const { container } = render(<CanvasCover engine={engine} status={createSiteCssStatus()} />);
    act(() => vi.advanceTimersByTime(CANVAS_COVER_TIMEOUT_MS - 1));
    expect(screen.queryByRole("alert")).toBeNull();

    act(() => vi.advanceTimersByTime(1));
    expect(cover(container)).not.toBeNull();
    expect(screen.getByRole("alert").textContent).toContain(
      "This page can't be shown with its theme yet, but your work is saved.",
    );
    expect(failures).toHaveBeenCalledWith("canvas.styles", expect.any(Error));

    // The styles a later try of the canvas's brings take it away.
    act(() => engine.showStyled());
    expect(cover(container)).toBeNull();
  });

  it("says so once the styles have failed for good, and Try Again says it's opening until they come or fail again (#2595)", () => {
    vi.useFakeTimers();
    const status = createSiteCssStatus();
    const retried = vi.fn();
    status.connect(retried);
    const { container } = render(
      <CanvasCover engine={createFakeEngine({ unstyled: true })} status={status} />,
    );
    // Every try failed before the wait was over.
    act(() => vi.advanceTimersByTime(10_000));
    act(() => status.failed.setState(true, true));
    expect(screen.getByRole("alert").textContent).toContain(
      "This page can't be shown with its theme yet, but your work is saved.",
    );
    // Said once: no wait runs while it says so.
    act(() => vi.advanceTimersByTime(CANVAS_COVER_TIMEOUT_MS));
    expect(failures).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Try Again" }));
    expect(retried).toHaveBeenCalledOnce();
    // Opening again, with nothing to press twice, for the whole wait again.
    expect(cover(container)).not.toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    act(() => vi.advanceTimersByTime(CANVAS_COVER_TIMEOUT_MS - 1));
    expect(screen.getByRole("status").textContent).toBe("Opening your site…");
    expect(screen.queryByRole("alert")).toBeNull();

    // Failed again: said again.
    act(() => status.failed.setState(true, true));
    expect(screen.getByRole("button", { name: "Try Again" })).not.toBeNull();
  });

  it("says it's opening again after Try Again, then that the styles failed once the wait is over again", () => {
    vi.useFakeTimers();
    render(
      <CanvasCover engine={createFakeEngine({ unstyled: true })} status={createSiteCssStatus()} />,
    );
    act(() => vi.advanceTimersByTime(CANVAS_COVER_TIMEOUT_MS));
    fireEvent.click(screen.getByRole("button", { name: "Try Again" }));
    expect(screen.queryByRole("alert")).toBeNull();

    act(() => vi.advanceTimersByTime(CANVAS_COVER_TIMEOUT_MS));
    expect(screen.getByRole("alert")).not.toBeNull();
  });

  it("covers the canvas before it has an engine", () => {
    const { container } = render(<CanvasCover engine={null} status={createSiteCssStatus()} />);
    expect(cover(container)).not.toBeNull();
  });
});
