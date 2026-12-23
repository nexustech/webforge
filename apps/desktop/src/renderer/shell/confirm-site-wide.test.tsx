// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askFirstForTest } from "../testing/fixtures.js";
import { createCommandRegistry } from "./commands.js";
import {
  createSiteWideConfirm,
  dropHeld,
  historyCommandMindingQuestions,
  pauseCommandsWhileAsking,
  SiteWideConfirmDialog,
} from "./confirm-site-wide.js";

afterEach(cleanup);

const deletePage = (affectedPages: number) => ({
  action: "Delete page 'About'?",
  description: "This deletes the page and its content.",
  confirm: "Delete Page",
  destructive: false,
  affectedPages,
  skippable: false,
});

describe("Undo and Redo keys around a site-wide question (#1344)", () => {
  /** A confirmation whose hook (the version's saving) waits until `saved` is called. */
  function waitingForVersion() {
    const confirm = createSiteWideConfirm({ askFirst: () => true });
    let saved: () => void = () => undefined;
    confirm.setBeforeSiteWideAction(
      () =>
        new Promise<void>((resolve) => {
          saved = resolve;
        }),
    );
    return { confirm, saved: () => saved() };
  }
  /** What each test holds back. */
  let held = new Set<() => void>();
  beforeEach(() => {
    held = new Set();
  });

  it("run at once while nothing is asked or waits", () => {
    const run = vi.fn((_command: string) => true);
    expect(
      historyCommandMindingQuestions(
        createSiteWideConfirm({ askFirst: () => true }),
        "undo",
        run,
        new Set(),
      ),
    ).toBe(true);
    expect(run).toHaveBeenCalledWith("undo");
  });

  it("do nothing while the question is open: the keys are the dialog's", () => {
    const { confirm } = waitingForVersion();
    void confirm.confirmSiteWide(deletePage(2));
    const run = vi.fn((_command: string) => true);
    expect(historyCommandMindingQuestions(confirm, "undo", run, held)).toBe(false);
    expect(historyCommandMindingQuestions(confirm, "cancel", run, held)).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it("wait for the answered change, in the order pressed, and come after it", async () => {
    const { confirm, saved } = waitingForVersion();
    const order: string[] = [];
    const change = confirm.confirmSiteWide(deletePage(2)).then(() => order.push("change"));
    confirm.answer(true);
    await Promise.resolve();
    expect(confirm.busy()).toBe(true);

    const run = (command: string) => {
      order.push(command);
      return true;
    };
    // Taken, so nothing else has the keys, but not run yet; Esc has nothing to cancel.
    expect(historyCommandMindingQuestions(confirm, "undo", run, held)).toBe(true);
    expect(historyCommandMindingQuestions(confirm, "redo", run, held)).toBe(true);
    expect(historyCommandMindingQuestions(confirm, "cancel", run, held)).toBe(false);
    expect(order).toEqual([]);

    expect(held.size).toBe(2);

    saved();
    await change;
    await vi.waitFor(() => expect(order).toEqual(["change", "undo", "redo"]));
    // Run, so nothing is held any more.
    expect(held.size).toBe(0);
  });

  it("hold nothing when the change is made as they're pressed (#1336 review)", () => {
    // Busy with no question, yet nothing waits: the confirmation runs the action at once.
    const confirm = {
      busy: () => true,
      current: () => null,
      afterChange: (action: () => void) => {
        action();
        return () => undefined;
      },
    };
    const run = vi.fn((_command: string) => true);
    expect(historyCommandMindingQuestions(confirm, "undo", run, held)).toBe(true);
    expect(run).toHaveBeenCalledWith("undo");
    expect(held.size).toBe(0);
  });

  it("are dropped, not run, once whoever took them stops listening (#1344 review)", async () => {
    const { confirm, saved } = waitingForVersion();
    const change = confirm.confirmSiteWide(deletePage(2));
    confirm.answer(true);
    await Promise.resolve();
    const run = vi.fn((_command: string) => true);
    expect(historyCommandMindingQuestions(confirm, "undo", run, held)).toBe(true);

    // The editor closes as the version saves: its Undo has nothing left to undo in.
    dropHeld(held);
    expect(held.size).toBe(0);
    saved();
    await change;
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(run).not.toHaveBeenCalled();
  });

  it("wait for an unasked change too, and run at once after it", async () => {
    const { confirm, saved } = waitingForVersion();
    const unasked = confirm.beforeUnaskedChange(deletePage(2));
    const run = vi.fn((_command: string) => true);
    expect(historyCommandMindingQuestions(confirm, "undo", run, held)).toBe(true);
    expect(run).not.toHaveBeenCalled();
    saved();
    await unasked;
    await vi.waitFor(() => expect(run).toHaveBeenCalledWith("undo"));
    confirm.afterChange(() => run("redo"));
    expect(run).toHaveBeenLastCalledWith("redo");
  });
});

describe("confirmSiteWide (D7)", () => {
  it("states how many pages change, and runs the hook before the confirmed action", async () => {
    const confirm = createSiteWideConfirm({ askFirst: () => true });
    const before = vi.fn();
    confirm.setBeforeSiteWideAction(before);
    render(
      <SiteWideConfirmDialog confirm={confirm} dontAskAgain={askFirstForTest().dontAskAgain} />,
    );

    let answer: Promise<boolean> | undefined;
    act(() => {
      answer = confirm.confirmSiteWide(deletePage(6));
    });
    expect(screen.getByRole("alertdialog", { name: "Delete page 'About'?" }).textContent).toContain(
      "This deletes the page and its content. 6 pages of your site will change. You can undo it afterwards.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Delete Page" }));

    await expect(answer).resolves.toBe(true);
    expect(before).toHaveBeenCalledWith(deletePage(6), { asked: true });
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("shows each new picture an AI app's question names, small, with what it would be (UA-8)", () => {
    const confirm = createSiteWideConfirm({ askFirst: () => true });
    render(
      <SiteWideConfirmDialog confirm={confirm} dontAskAgain={askFirstForTest().dontAskAgain} />,
    );

    act(() => {
      void confirm.confirmSiteWide({
        action: "Allow Claude to Change Site Settings: General?",
        description: "Logo: from none to the image “logo.png”.",
        confirm: "Allow",
        destructive: false,
        affectedPages: 6,
        skippable: false,
        pictures: [{ label: "Logo", src: "webforge-media://thumbnail/abc" }],
      });
    });

    const dialog = screen.getByRole("alertdialog");
    const figure = dialog.querySelector("figure");
    expect(figure?.querySelector("img")?.getAttribute("src")).toBe(
      "webforge-media://thumbnail/abc",
    );
    expect(figure?.querySelector("figcaption")?.textContent).toBe("Logo");
  });

  it("offers an AI app's question to let it work without asking on this site, by keyboard too (UA-9)", async () => {
    const confirm = createSiteWideConfirm({ askFirst: () => true });
    render(
      <SiteWideConfirmDialog confirm={confirm} dontAskAgain={askFirstForTest().dontAskAgain} />,
    );
    const allowAlways = vi.fn();

    let answer: Promise<boolean> | undefined;
    act(() => {
      answer = confirm.confirmSiteWide({ ...deletePage(6), allowAlways });
    });
    const offer = screen.getByRole("button", { name: "Allow, and Don't Ask Again on This Site" });
    offer.focus();
    await userEvent.keyboard("{Enter}");

    await expect(answer).resolves.toBe(true);
    expect(allowAlways).toHaveBeenCalledOnce();

    // A question without it, such as the person's own, offers nothing more.
    act(() => {
      void confirm.confirmSiteWide(deletePage(6));
    });
    expect(
      screen.queryByRole("button", { name: "Allow, and Don't Ask Again on This Site" }),
    ).toBeNull();
  });

  it("resolves false when cancelled, without the hook; one page is said so", async () => {
    const confirm = createSiteWideConfirm({ askFirst: () => true });
    const before = vi.fn();
    confirm.setBeforeSiteWideAction(before);
    render(
      <SiteWideConfirmDialog confirm={confirm} dontAskAgain={askFirstForTest().dontAskAgain} />,
    );

    let answer: Promise<boolean> | undefined;
    act(() => {
      answer = confirm.confirmSiteWide(deletePage(1));
    });
    expect(screen.getByRole("alertdialog").textContent).toContain(
      "1 page of your site will change.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await expect(answer).resolves.toBe(false);
    expect(before).not.toHaveBeenCalled();
  });

  it("cancels a question still open when another comes, and never lets a failed hook block", async () => {
    const confirm = createSiteWideConfirm({ askFirst: () => true });
    const remove = confirm.setBeforeSiteWideAction(() => Promise.reject(new Error("no version")));

    const first = confirm.confirmSiteWide(deletePage(2));
    const second = confirm.confirmSiteWide(deletePage(3));
    expect(confirm.current()?.affectedPages).toBe(3);
    confirm.answer(true);

    await expect(first).resolves.toBe(false);
    await expect(second).resolves.toBe(true);
    remove();
    remove();
    const third = confirm.confirmSiteWide(deletePage(1));
    confirm.answer(true);
    await expect(third).resolves.toBe(true);
  });

  it("runs the hook before a change that asks no question, which a failed hook never blocks (4.6)", async () => {
    const confirm = createSiteWideConfirm({ askFirst: () => true });
    const before = vi.fn();
    const remove = confirm.setBeforeSiteWideAction(before);
    const fonts = {
      action: "Changed fonts",
      confirm: "Changed fonts",
      destructive: false,
      affectedPages: 4,
      skippable: false,
    };

    await confirm.beforeUnaskedChange(fonts);
    expect(before).toHaveBeenCalledWith(fonts, { asked: false });
    expect(confirm.current()).toBeNull();

    remove();
    confirm.setBeforeSiteWideAction(() => {
      throw new Error("no version");
    });
    await expect(confirm.beforeUnaskedChange(fonts)).resolves.toBeUndefined();
  });

  it("says a change waits for its version, asked or not, till it's saved or fails (#1949)", async () => {
    const confirm = createSiteWideConfirm({ askFirst: () => true });
    let save: (ok: boolean) => void = () => undefined;
    confirm.setBeforeSiteWideAction(
      () =>
        new Promise<void>((resolve, reject) => {
          save = (ok) => (ok ? resolve() : reject(new Error("no version")));
        }),
    );
    const told = vi.fn();
    confirm.subscribe(told);
    const fonts = {
      action: "Changed fonts",
      confirm: "Changed fonts",
      destructive: false,
      affectedPages: 4,
      skippable: false,
    };
    expect(confirm.savingFirst()).toBe(false);

    // Unasked: from the first moment, and told to whoever listens.
    const unasked = confirm.beforeUnaskedChange(fonts);
    expect(confirm.savingFirst()).toBe(true);
    expect(told).toHaveBeenCalled();
    save(true);
    await unasked;
    expect(confirm.savingFirst()).toBe(false);

    // Asked: not while the question is open, which waits for the person; once it's answered.
    const asked = confirm.confirmSiteWide(deletePage(3));
    expect(confirm.savingFirst()).toBe(false);
    confirm.answer(true);
    expect(confirm.savingFirst()).toBe(true);
    // A failed save ends it too.
    save(false);
    await asked;
    expect(confirm.savingFirst()).toBe(false);
  });

  it("pauses the window's commands while it asks, so nothing changes the site meanwhile", () => {
    const confirm = createSiteWideConfirm({ askFirst: () => true });
    const registry = createCommandRegistry();
    const undo = vi.fn();
    registry.register({ id: "edit.undo", label: "Undo", run: undo });
    const stop = pauseCommandsWhileAsking(confirm, registry);

    void confirm.confirmSiteWide(deletePage(2));
    expect(registry.run("edit.undo")).toBe(false);
    void confirm.confirmSiteWide(deletePage(3));
    confirm.answer(false);
    expect(registry.run("edit.undo")).toBe(true);

    void confirm.confirmSiteWide(deletePage(2));
    stop();
    expect(registry.run("edit.undo")).toBe(true);
    expect(undo).toHaveBeenCalledTimes(2);
  });

  it("keeps Undo paused until the answered change has its version, so Undo never lands first (4.6)", async () => {
    const confirm = createSiteWideConfirm({ askFirst: () => true });
    const registry = createCommandRegistry();
    registry.register({ id: "edit.undo", label: "Undo", run: vi.fn() });
    pauseCommandsWhileAsking(confirm, registry);
    let saved: () => void = () => undefined;
    confirm.setBeforeSiteWideAction(
      () =>
        new Promise<void>((resolve) => {
          saved = resolve;
        }),
    );

    const answer = confirm.confirmSiteWide(deletePage(2));
    confirm.answer(true);
    await Promise.resolve();
    expect(confirm.current()).toBeNull();
    expect(confirm.busy()).toBe(true);
    expect(registry.run("edit.undo")).toBe(false);

    let made = false;
    const change = answer.then(() => {
      made = true;
      // The change is made before Undo works again: nothing pressed meanwhile came first.
      expect(confirm.busy()).toBe(false);
    });
    saved();
    await change;
    expect(made).toBe(true);
    expect(registry.run("edit.undo")).toBe(true);

    // An unasked theme change waits the same way.
    const unasked = confirm.beforeUnaskedChange(deletePage(2));
    expect(confirm.busy()).toBe(true);
    saved();
    await unasked;
    expect(confirm.busy()).toBe(false);
  });
});

describe("Ask before changes that reach beyond this page, off (#2543)", () => {
  const skippable = { ...deletePage(6), skippable: true };

  it("makes a skippable change without asking, after the same version, telling who listens first", async () => {
    let askFirst = false;
    const confirm = createSiteWideConfirm({ askFirst: () => askFirst });
    const order: string[] = [];
    confirm.setBeforeSiteWideAction((_action, { asked }) => {
      order.push(`version (asked: ${String(asked)})`);
    });
    confirm.onSkipped((action) => order.push(`skipped ${action.confirm}`));
    render(
      <SiteWideConfirmDialog confirm={confirm} dontAskAgain={askFirstForTest().dontAskAgain} />,
    );

    let answer: Promise<boolean> | undefined;
    act(() => {
      answer = confirm.confirmSiteWide(skippable);
    });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await expect(answer).resolves.toBe(true);
    // The version a question's answer saves, then the notice, then the change (the caller's).
    expect(order).toEqual(["version (asked: true)", "skipped Delete Page"]);

    // Turned back on in Settings: the next question asks, with no restart.
    askFirst = true;
    act(() => {
      void confirm.confirmSiteWide(skippable);
    });
    expect(screen.getByRole("alertdialog", { name: "Delete page 'About'?" })).toBeTruthy();
    expect(order).toHaveLength(2);
  });

  it("still asks what Undo can't bring back, and what isn't skippable (an AI app's)", () => {
    const confirm = createSiteWideConfirm({ askFirst: () => false });
    const skipped = vi.fn();
    confirm.onSkipped(skipped);

    void confirm.confirmSiteWide({ ...skippable, destructive: true });
    expect(confirm.current()?.destructive).toBe(true);
    void confirm.confirmSiteWide(deletePage(6));
    expect(confirm.current()?.skippable).toBe(false);
    expect(skipped).not.toHaveBeenCalled();
  });

  it("offers Don't ask me again only on a question the preference could skip", async () => {
    const confirm = createSiteWideConfirm({ askFirst: () => true });
    const dontAskAgain = vi.fn();
    render(
      <SiteWideConfirmDialog
        confirm={confirm}
        dontAskAgain={{ label: "Don't ask me again", onConfirmed: dontAskAgain }}
      />,
    );
    const tick = () => screen.queryByRole("checkbox", { name: "Don't ask me again" });

    for (const action of [deletePage(6), { ...skippable, destructive: true }]) {
      act(() => {
        void confirm.confirmSiteWide(action);
      });
      expect(tick()).toBeNull();
    }
    let answer: Promise<boolean> | undefined;
    act(() => {
      answer = confirm.confirmSiteWide(skippable);
    });
    await userEvent.click(tick() as HTMLElement);
    await userEvent.click(screen.getByRole("button", { name: "Delete Page" }));
    await expect(answer).resolves.toBe(true);
    expect(dontAskAgain).toHaveBeenCalledOnce();
  });
});
