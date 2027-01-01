// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toaster, toast, UNTIL_CLOSED } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { siteCssArea } from "./area.js";
import type { EditorContext } from "./areas.js";
import { tellStylesOutdated } from "./canvas-styles-notice.js";
import { createSiteCssStatus } from "./site-css.js";
import { CanvasStylesStatus } from "./window-services.js";

afterEach(() => {
  toast.dismiss();
  cleanup();
});

const WORDS = t("canvas.stylesOutdated.message");

describe("the notice that the canvas shows older styles (#3162)", () => {
  it("is said once, tries again, and goes as newer styles come", async () => {
    const status = createSiteCssStatus();
    const again = vi.fn();
    const said = vi.spyOn(toast, "error");
    status.connect(again);
    render(<Toaster theme="light" />);
    const stop = tellStylesOutdated(status);
    act(() => status.outdated.setState(true, true));
    act(() => status.outdated.setState(true, true));
    expect(await screen.findAllByText(WORDS)).toHaveLength(1);
    expect(said).toHaveBeenLastCalledWith(WORDS, expect.objectContaining(UNTIL_CLOSED));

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

  it("is what the editor's area says, until the editor goes", async () => {
    const status = createSiteCssStatus();
    render(<Toaster theme="light" />);
    // Only what the area uses of the editor before its canvas is there.
    const remove = siteCssArea.register({
      engine: { whileMounted: () => () => undefined },
      use: (service: unknown) => (service === CanvasStylesStatus ? status : undefined),
    } as unknown as EditorContext);

    act(() => status.outdated.setState(true, true));
    expect(await screen.findByText(WORDS)).toBeTruthy();
    act(() => remove?.());
    await waitFor(() => expect(screen.queryByText(WORDS)).toBeNull());
  });
});
