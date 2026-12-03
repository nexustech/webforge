// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  endSiteOpening,
  isSiteOpening,
  openSiteWith,
  siteChosen,
  takeFocusBack,
  useSiteOpeningShown,
} from "./open-site.js";
import { takeStartupNotice } from "./startup-notices.js";

const project = {
  sessionId: "9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d",
  name: "Bakery",
  fileName: "Bakery.wforge",
  formatVersion: 1,
  syncService: null,
};

// An opened site keeps the window waiting until it starts over, which a test's `restart` doesn't do.
afterEach(endSiteOpening);

describe("openSiteWith", () => {
  it("restarts the window with the site once it is open", async () => {
    const restart = vi.fn();

    await expect(
      openSiteWith(async () => ({ status: "opened", project }), restart),
    ).resolves.toBeUndefined();
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it("asks for its notice before the window starts over, only when the site opened (#1740)", async () => {
    sessionStorage.clear();
    const restart = vi.fn(() => {
      // Asked for by the time the window starts over.
      expect(takeStartupNotice()).toBe("siteCreated");
    });

    await openSiteWith(async () => ({ status: "opened", project }), restart, {
      notice: "siteCreated",
    });
    expect(restart).toHaveBeenCalledOnce();

    endSiteOpening();
    await openSiteWith(async () => ({ status: "canceled" }), vi.fn(), { notice: "siteCreated" });
    await openSiteWith(async () => ({ status: "failed", reason: "not-a-project" }), vi.fn(), {
      notice: "siteOpenedFromZip",
    });
    expect(takeStartupNotice()).toBeUndefined();
    // A site the person chose to open asks for none.
    endSiteOpening();
    await openSiteWith(async () => ({ status: "opened", project }), vi.fn());
    expect(takeStartupNotice()).toBeUndefined();
  });

  it("does nothing when the user cancels", async () => {
    const restart = vi.fn();

    await expect(
      openSiteWith(async () => ({ status: "canceled" }), restart),
    ).resolves.toBeUndefined();
    expect(restart).not.toHaveBeenCalled();
  });

  it("returns what to tell the user when opening fails or the call itself fails", async () => {
    const restart = vi.fn();

    await expect(
      openSiteWith(async () => ({ status: "failed", reason: "not-a-project" }), restart),
    ).resolves.toBe("This file isn't a Webforge site. Choose a file ending in .wforge.");
    await expect(
      openSiteWith(async () => {
        throw new Error("IPC gone");
      }, restart),
    ).resolves.toBe("Webforge couldn't open the site. Try again, or restart Webforge first.");
    expect(restart).not.toHaveBeenCalled();
  });

  it("says a damaged site with no backup is damaged, and what to do next, as main has no box for it (#1733)", async () => {
    // The start screen shows this above its list, with Choose Another File…; the editor, a notice.
    await expect(
      openSiteWith(async () => ({ status: "failed", reason: "corrupt" }), vi.fn()),
    ).resolves.toBe(
      "This site file is damaged and can't be opened. Choose another file, or a copy of the site you saved.",
    );
  });

  it("opens one site at a time, however it's asked for (#1745)", async () => {
    let answer: (result: { status: "canceled" }) => void = () => undefined;
    const first = vi.fn(() => new Promise<{ status: "canceled" }>((resolve) => (answer = resolve)));
    const second = vi.fn(async () => ({ status: "opened" as const, project }));
    const restart = vi.fn();

    const opening = openSiteWith(first, restart);
    expect(isSiteOpening()).toBe(true);
    // A second way in (Ctrl+O, the File menu, a card) while the first is going does nothing.
    await expect(openSiteWith(second, restart)).resolves.toBeUndefined();
    expect(second).not.toHaveBeenCalled();

    answer({ status: "canceled" });
    await opening;
    expect(isSiteOpening()).toBe(false);
    // Once it's over, another can start.
    await openSiteWith(second, restart);
    expect(second).toHaveBeenCalledOnce();
    expect(restart).toHaveBeenCalledOnce();
  });

  it("keeps the window waiting once a site has opened, until it starts over", async () => {
    await openSiteWith(async () => ({ status: "opened", project }), vi.fn());
    expect(isSiteOpening()).toBe(true);

    const another = vi.fn(async () => ({ status: "canceled" as const }));
    await openSiteWith(another, vi.fn());
    expect(another).not.toHaveBeenCalled();
  });

  it("ends the wait when it fails, and gives back what had the focus", async () => {
    const button = document.createElement("button");
    document.body.append(button);
    button.focus();

    await openSiteWith(async () => {
      throw new Error("IPC gone");
    }, vi.fn());

    expect(isSiteOpening()).toBe(false);
    expect(takeFocusBack()).toBe(button);
    // Once.
    expect(takeFocusBack()).toBeNull();
    button.remove();
  });

  it("waits behind main's dialog until a file is chosen, still holding the lock (#1745)", async () => {
    const { result } = renderHook(() => useSiteOpeningShown());
    let answer: (result: { status: "canceled" }) => void = () => undefined;
    const opening = openSiteWith(() => new Promise((resolve) => (answer = resolve)), vi.fn(), {
      choosing: true,
    });

    expect(isSiteOpening()).toBe(true);
    expect(result.current).toBe(false);
    act(() => siteChosen());
    expect(result.current).toBe(true);
    answer({ status: "canceled" });
    await act(async () => void (await opening));
    expect(result.current).toBe(false);
    // Said with nothing opening, it changes nothing.
    act(() => siteChosen());
    expect(isSiteOpening()).toBe(false);
  });
});
