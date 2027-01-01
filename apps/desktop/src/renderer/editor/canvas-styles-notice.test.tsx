// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toaster, toast, UNTIL_CLOSED } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { siteCssArea } from "./area.js";
import type { EditorContext } from "./areas.js";
import { tellCanvasOutdated } from "./canvas-styles-notice.js";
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
    const stop = tellCanvasOutdated(status);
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

  it("is one notice for both, until neither is outdated, and Try Again asks for what is", async () => {
    const source = () => {
      const outdated = createStore<boolean>(() => false);
      return { outdated, retry: vi.fn(() => outdated.setState(false, true)) };
    };
    const [styles, drawings] = [source(), source()];
    render(<Toaster theme="light" />);
    const stop = tellCanvasOutdated(styles, drawings);
    act(() => drawings.outdated.setState(true, true));
    act(() => styles.outdated.setState(true, true));
    expect(await screen.findAllByText(WORDS)).toHaveLength(1);

    act(() => styles.outdated.setState(false, true));
    expect(screen.getAllByText(WORDS)).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Try Again" }));
    expect(styles.retry).not.toHaveBeenCalled();
    expect(drawings.retry).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByText(WORDS)).toBeNull());
    act(stop);
  });

  it("comes back after it's closed only for what it hadn't said, or what went out of date again", async () => {
    const source = () => ({ outdated: createStore<boolean>(() => false), retry: vi.fn() });
    const [styles, drawings] = [source(), source()];
    render(<Toaster theme="light" />);
    const stop = tellCanvasOutdated(styles, drawings);
    const close = async () => {
      await userEvent.click(screen.getByRole("button", { name: t("ui.close") }));
      await waitFor(() => expect(screen.queryByText(WORDS)).toBeNull());
    };
    act(() => drawings.outdated.setState(true, true));
    expect(await screen.findByText(WORDS)).toBeTruthy();
    await close();

    act(() => styles.outdated.setState(true, true));
    expect(await screen.findAllByText(WORDS)).toHaveLength(1);
    await close();

    // One of the two mended: the other was said, and closed.
    const shown = vi.spyOn(toast, "error").mockClear();
    act(() => styles.outdated.setState(false, true));
    expect(shown).not.toHaveBeenCalled();
    act(() => styles.outdated.setState(true, true));
    expect(await screen.findAllByText(WORDS)).toHaveLength(1);
    act(stop);
  });

  it("is what the editor's area says, until the editor goes", async () => {
    const status = createSiteCssStatus();
    const drawings = { outdated: createStore<boolean>(() => false), retry: vi.fn() };
    render(<Toaster theme="light" />);
    // Only what the area uses of the editor before its canvas is there.
    const remove = siteCssArea.register({
      engine: { whileMounted: () => () => undefined },
      use: (service: unknown) => (service === CanvasStylesStatus ? status : drawings),
    } as unknown as EditorContext);

    act(() => drawings.outdated.setState(true, true));
    expect(await screen.findByText(WORDS)).toBeTruthy();
    act(() => drawings.outdated.setState(false, true));
    await waitFor(() => expect(screen.queryByText(WORDS)).toBeNull());
    act(() => status.outdated.setState(true, true));
    expect(await screen.findByText(WORDS)).toBeTruthy();
    act(() => remove?.());
    await waitFor(() => expect(screen.queryByText(WORDS)).toBeNull());
  });
});
