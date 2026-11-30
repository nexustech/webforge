// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { LOADING_DELAY_MS } from "@webforge/editor-ui";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectResult } from "../../shared/ipc-contract.js";
import { endSiteOpening, openSiteWith, siteChosen } from "./open-site.js";
import { SiteOpeningNotice } from "./SiteOpeningNotice.js";

afterEach(() => {
  cleanup();
  endSiteOpening();
  vi.useRealTimers();
});

describe("SiteOpeningNotice (#1745)", () => {
  it("says a site is opening once it has taken a second, in the editor as on the start screen", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    render(<SiteOpeningNotice className="fixed" />);
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("");

    // File › Open, then File › Open again: the second does nothing, and the notice says why.
    const open = vi.fn(() => new Promise<ProjectResult>(() => undefined));
    await act(async () => void openSiteWith(open, vi.fn()));
    await act(async () => void openSiteWith(open, vi.fn()));
    expect(open).toHaveBeenCalledOnce();
    expect(status.textContent).toBe("");
    await act(async () => vi.advanceTimersByTime(LOADING_DELAY_MS));

    expect(status.textContent).toBe("Opening your site…");
    expect(status.className).toContain("fixed");
  });

  it("names the site to a screen reader only, when its card says it", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    render(<SiteOpeningNotice className="fixed" name="Rosa's Bakery" />);

    await act(async () => void openSiteWith(() => new Promise(() => undefined), vi.fn()));
    await act(async () => vi.advanceTimersByTime(LOADING_DELAY_MS));

    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Opening “Rosa's Bakery”…");
    expect(status.className).toContain("sr-only");
  });

  it("says nothing while the person chooses in main's dialog, and nothing if they cancel", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    render(<SiteOpeningNotice className="fixed" />);
    const status = screen.getByRole("status");
    let answer: (result: ProjectResult) => void = () => undefined;

    const opening = openSiteWith(
      () => new Promise<ProjectResult>((resolve) => (answer = resolve)),
      vi.fn(),
      { choosing: true },
    );
    await act(async () => vi.advanceTimersByTime(5 * LOADING_DELAY_MS));
    expect(status.textContent).toBe("");

    // Cancelled: nothing was ever said.
    await act(async () => {
      answer({ status: "canceled" });
      await opening;
    });
    await act(async () => vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(status.textContent).toBe("");

    // Chosen: said after the one delay from then.
    void openSiteWith(() => new Promise<ProjectResult>(() => undefined), vi.fn(), {
      choosing: true,
    });
    await act(async () => siteChosen());
    await act(async () => vi.advanceTimersByTime(LOADING_DELAY_MS - 1));
    expect(status.textContent).toBe("");
    await act(async () => vi.advanceTimersByTime(1));
    expect(status.textContent).toBe("Opening your site…");
  });
});
