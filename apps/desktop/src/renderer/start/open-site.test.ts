// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { toast } from "@webforge/editor-ui";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  endSiteOpening,
  isSiteOpening,
  openSiteWith,
  siteAsking,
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
    ).resolves.toEqual({ status: "opened" });
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["Documents", "Your new site is saved as “New.wforge” in Documents."],
    ["", "Your new site is saved as “New.wforge”."],
  ])(
    "says where a new site is that isn't open, as the person kept working, in “%s” (#2751)",
    async (folder, title) => {
      const said = vi.spyOn(toast, "success").mockReturnValue("");
      onTestFinished(() => said.mockRestore());
      const restart = vi.fn();

      await expect(
        openSiteWith(
          async () => ({ status: "canceled", made: { fileName: "New.wforge", folder } }),
          restart,
        ),
      ).resolves.toEqual({ status: "saved" });

      expect(said).toHaveBeenCalledExactlyOnceWith(title, {
        description:
          "It isn't open, as you chose to keep working on this one. To open it, choose File › Open Site…",
        // The only word of it: it stays until it's closed.
        duration: Number.POSITIVE_INFINITY,
        closeButton: true,
      });
      expect(restart).not.toHaveBeenCalled();
    },
  );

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

    await expect(openSiteWith(async () => ({ status: "canceled" }), restart)).resolves.toEqual({
      status: "canceled",
    });
    expect(restart).not.toHaveBeenCalled();
  });

  it("returns what to tell the user when opening fails or the call itself fails", async () => {
    const restart = vi.fn();

    await expect(
      openSiteWith(async () => ({ status: "failed", reason: "not-a-project" }), restart),
    ).resolves.toEqual({
      status: "failed",
      message: "This file isn't a Webforge site. Choose a file ending in .wforge.",
    });
    await expect(
      openSiteWith(async () => {
        throw new Error("IPC gone");
      }, restart),
    ).resolves.toEqual({
      status: "failed",
      message: "Webforge couldn't open the site. Try again, or restart Webforge first.",
    });
    expect(restart).not.toHaveBeenCalled();
  });

  it("says a damaged site with no backup is damaged, and what to do next, as main has no box for it (#1733)", async () => {
    // The start screen shows this above its list, with Choose Another File…; the editor, a notice.
    await expect(
      openSiteWith(async () => ({ status: "failed", reason: "corrupt" }), vi.fn()),
    ).resolves.toEqual({
      status: "failed",
      message:
        "This site file is damaged and can't be opened. Choose another file, or a copy of the site you saved.",
    });
  });

  it("opens one site at a time, however it's asked for (#1745)", async () => {
    let answer: (result: { status: "canceled" }) => void = () => undefined;
    const first = vi.fn(() => new Promise<{ status: "canceled" }>((resolve) => (answer = resolve)));
    const second = vi.fn(async () => ({ status: "opened" as const, project }));
    const restart = vi.fn();

    const opening = openSiteWith(first, restart);
    expect(isSiteOpening()).toBe(true);
    // A second way in (Ctrl+O, the File menu, a card) while the first is going does nothing.
    await expect(openSiteWith(second, restart)).resolves.toEqual({ status: "busy" });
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

  it("leaves it to a form that says so itself, whatever it's waiting for (#3162)", async () => {
    const { result } = renderHook(() => useSiteOpeningShown());
    void openSiteWith(() => new Promise(() => undefined), vi.fn(), {
      choosing: true,
      saidByForm: true,
    });
    act(() => siteChosen());
    expect(isSiteOpening()).toBe(true);
    expect(result.current).toBe(false);
  });

  describe("hides its notice whenever main asks the person something again (#1788)", () => {
    /** An open whose answer is given by hand, and whether its notice shows, after each step. */
    function opening(choosing: boolean) {
      const { result } = renderHook(() => useSiteOpeningShown());
      let answer: (result: { status: "opened" | "canceled"; project?: typeof project }) => void =
        () => undefined;
      const restart = vi.fn();
      let done: Promise<unknown> = Promise.resolve();
      // Begun inside act, so the window has drawn its first state before each check.
      act(() => {
        done = openSiteWith(
          () => new Promise((resolve) => (answer = resolve as typeof answer)),
          restart,
          { choosing },
        );
      });
      return {
        shown: () => result.current,
        answer: (value: Parameters<typeof answer>[0]) => answer(value),
        done,
        restart,
      };
    }

    it("Open as New Site: nothing under its Save dialog, then the notice once it's chosen", async () => {
      const open = opening(true);
      expect(open.shown()).toBe(false);
      act(() => siteChosen());
      expect(open.shown()).toBe(true);
      open.answer({ status: "opened", project });
      await act(async () => void (await open.done));
      expect(open.restart).toHaveBeenCalledOnce();
    });

    it("Open Site from ZIP: the notice while it reads, none under the Save dialog, then back", async () => {
      const open = opening(true);
      // The ZIP's dialog, then its reading.
      expect(open.shown()).toBe(false);
      act(() => siteChosen());
      expect(open.shown()).toBe(true);
      // Where to save it.
      act(() => siteAsking());
      expect(open.shown()).toBe(false);
      expect(isSiteOpening()).toBe(true);
      act(() => siteChosen());
      expect(open.shown()).toBe(true);
      open.answer({ status: "opened", project });
      await act(async () => void (await open.done));
      expect(open.restart).toHaveBeenCalledOnce();
    });

    it("Open Site from ZIP, its Save dialog canceled: the wait ends, with nothing shown", async () => {
      const open = opening(true);
      act(() => siteChosen());
      act(() => siteAsking());
      open.answer({ status: "canceled" });
      await act(async () => void (await open.done));
      expect(isSiteOpening()).toBe(false);
      expect(open.shown()).toBe(false);
      expect(open.restart).not.toHaveBeenCalled();
    });

    it("a damaged site from Recent: the notice at once, none under the backups' question, then back", async () => {
      const open = opening(false);
      // No dialog first: shown at once.
      expect(open.shown()).toBe(true);
      act(() => siteAsking());
      expect(open.shown()).toBe(false);
      act(() => siteChosen());
      expect(open.shown()).toBe(true);
      open.answer({ status: "opened", project });
      await act(async () => void (await open.done));
    });

    it("changes nothing when nothing is opening", () => {
      const { result } = renderHook(() => useSiteOpeningShown());
      act(() => siteAsking());
      expect(isSiteOpening()).toBe(false);
      expect(result.current).toBe(false);
    });
  });
});
