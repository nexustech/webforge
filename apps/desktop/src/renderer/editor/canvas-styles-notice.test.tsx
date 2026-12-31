// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toaster, toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { tellStylesOutdated } from "./canvas-styles-notice.js";
import { createSiteCssStatus } from "./site-css.js";

afterEach(() => {
  toast.dismiss();
  cleanup();
});

const WORDS = t("canvas.stylesOutdated.message");

describe("the notice that the canvas shows older styles (#3162)", () => {
  it("is said once, tries again, and goes as newer styles come", async () => {
    const status = createSiteCssStatus();
    const again = vi.fn();
    status.connect(again);
    render(<Toaster theme="light" />);
    const stop = tellStylesOutdated(status);
    act(() => status.outdated.setState(true, true));
    act(() => status.outdated.setState(true, true));
    expect(await screen.findAllByText(WORDS)).toHaveLength(1);

    await userEvent.click(screen.getByRole("button", { name: "Try Again" }));
    expect(again).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByText(WORDS)).toBeNull());

    // Failed again: said again, until styles come.
    act(() => status.outdated.setState(true, true));
    expect(await screen.findByText(WORDS)).toBeTruthy();
    act(() => status.outdated.setState(false, true));
    await waitFor(() => expect(screen.queryByText(WORDS)).toBeNull());

    act(() => status.outdated.setState(true, true));
    expect(await screen.findByText(WORDS)).toBeTruthy();
    act(stop);
    await waitFor(() => expect(screen.queryByText(WORDS)).toBeNull());
  });
});
