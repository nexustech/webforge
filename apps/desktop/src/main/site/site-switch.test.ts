import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { appEvents } from "../../shared/ipc/app.js";
import type { ProjectEvent } from "../../shared/ipc/project.js";
import type { EventArgs } from "../../shared/ipc-event.js";
import type { FlushAnswer } from "../flush-on-close.js";
import type { Leaving, LeavingChoice, LeavingReason } from "../unsaved-question.js";
import { inlineSiteReaders } from "./site-readers.test-helper.js";
import { createSiteSwitch, type LeaveAnswer, type SiteSwitchOptions } from "./site-switch.js";

function setUp(
  path: string | undefined,
  capture: (signal: AbortSignal) => Promise<Uint8Array | undefined>,
  captureTimeoutMs?: number,
  unsaved: {
    flush?: FlushAnswer;
    choice?: "stay" | "leave";
    publishing?: true;
    dialog?: boolean;
    /** Whether the page answers: it does, unless a test says the start screen is still loading. */
    answers?: false;
  } = {},
) {
  const order: string[] = [];
  const requestFlush = vi.fn(async () => {
    order.push("flush");
    return { save: unsaved.flush ?? "saved", dialog: unsaved.dialog ?? false };
  });
  const askUnsaved = vi.fn(async (leaving: Leaving): Promise<LeavingChoice> => {
    const costs: LeavingReason[] = [
      ...(leaving.unsaved ? (["unsaved"] as const) : []),
      ...(leaving.dialog ? (["dialog"] as const) : []),
      ...(unsaved.publishing === true ? (["publishing-netlify"] as const) : []),
    ];
    const agreed = new Set(leaving.agreed);
    const asked = costs.filter((cost) => !agreed.has(cost));
    if (asked.length === 0) return agreed;
    leaving.onAsk?.();
    order.push(`ask: ${asked.join(", ")}`);
    return unsaved.choice === "leave" ? new Set([...agreed, ...asked]) : "stay";
  });
  const saveThumbnail = vi.fn(async () => {
    order.push("thumbnail");
  });
  const siteSwitch = createSiteSwitch({
    currentPath: () => path,
    readers: {
      ...inlineSiteReaders(),
      stopReadingVersions: () => void order.push("stop reading versions"),
    },
    requestFlush,
    answers: () => unsaved.answers ?? true,
    question: { ask: askUnsaved },
    publishing: () => unsaved.publishing === true,
    capture,
    recent: { saveThumbnail },
    pageReplaced: () => undefined,
    // Told only where a question can come: a window is optional.
    ...(unsaved.choice === undefined
      ? {}
      : { tellWindow: (event: ProjectEvent) => order.push(event.channel) }),
    ...(captureTimeoutMs === undefined ? {} : { captureTimeoutMs }),
  });
  return { siteSwitch, requestFlush, askUnsaved, saveThumbnail, order };
}

describe("createSiteSwitch", () => {
  it("saves the open site, then stores its canvas as the Recent thumbnail", async () => {
    const jpeg = new Uint8Array([0xff, 0xd8]);
    const { siteSwitch, saveThumbnail, order } = setUp("/sites/a.wforge", async () => jpeg);

    await siteSwitch.leaveSite();

    // A version being read is stopped first: the save would wait behind it (#2751).
    expect(order).toEqual(["stop reading versions", "flush", "thumbnail"]);
    expect(saveThumbnail).toHaveBeenCalledWith("/sites/a.wforge", jpeg);
  });

  it("saves the open site again before a new one takes its place, with no second picture (#2751)", async () => {
    const { siteSwitch, order } = setUp("/sites/a.wforge", async () => new Uint8Array([1]));

    expect(await siteSwitch.switches.saveAgain("go")).toBe("go");

    // Nor does it wait behind a version being read.
    expect(order).toEqual(["stop reading versions", "flush"]);
  });

  it("asks when that save fails, and keeps the site if the person keeps working (#2751)", async () => {
    const { siteSwitch, order } = setUp("/sites/a.wforge", async () => undefined, undefined, {
      flush: "not-saved",
      choice: "stay",
    });

    expect(await siteSwitch.switches.saveAgain("go")).toBe("stay");

    expect(order).toContain("ask: unsaved");
  });

  it("never asks again about changes the person already let go (#2751)", async () => {
    const left = setUp("/sites/a.wforge", async () => undefined, undefined, {
      flush: "not-saved",
      choice: "leave",
    });
    expect(await left.siteSwitch.switches.saveAgain("left-unsaved")).toBe("left-unsaved");
    expect(left.order).toEqual([]);
  });

  it("does nothing without an open site while the start screen is still loading", async () => {
    const capture = vi.fn(async () => new Uint8Array());
    const { siteSwitch, order } = setUp(undefined, capture, undefined, { answers: false });

    expect(await siteSwitch.leaveSite()).toBe("go");
    expect(await siteSwitch.switches.saveAgain("go")).toBe("go");

    // Not even asked: it couldn't answer, and the site would wait for it (#3244).
    expect(order).toEqual([]);
    expect(capture).not.toHaveBeenCalled();
  });

  it("asks about New Site part-way through on the start screen, with nothing to picture (#3244)", async () => {
    const capture = vi.fn(async () => new Uint8Array());
    const kept = setUp(undefined, capture, undefined, { dialog: true, choice: "stay" });
    expect(await kept.siteSwitch.leaveSite()).toBe("stay");
    expect(await kept.siteSwitch.switches.saveAgain("go")).toBe("stay");

    const plain = setUp(undefined, capture);
    expect(await plain.siteSwitch.leaveSite()).toBe("go");
    expect(plain.saveThumbnail).not.toHaveBeenCalled();
    expect(capture).not.toHaveBeenCalled();
  });

  it("asks about an open dialog's changes once, at once, with no picture (#3244)", async () => {
    const capture = vi.fn(async () => new Uint8Array([0xff, 0xd8]));
    const { siteSwitch, order } = setUp("/sites/a.wforge", capture, undefined, {
      dialog: true,
      choice: "leave",
    });
    const left = await siteSwitch.switches.beforeSwitch();
    expect(left).toEqual({ agreed: new Set(["dialog"]) });
    expect(order.slice(1)).toEqual([
      "flush",
      "project:asking-unsaved",
      "ask: dialog",
      "project:chosen",
    ]);
    expect(capture).not.toHaveBeenCalled();
    // The new site made, the dialog is still there with what they let go.
    order.length = 0;
    expect(await siteSwitch.switches.saveAgain(left)).toEqual(left);
    expect(order).toEqual(["stop reading versions", "flush"]);
  });

  it("takes leave to lose a dialog's changes as leave for nothing else (#3244)", async () => {
    const { siteSwitch, order } = setUp("/sites/a.wforge", async () => undefined, undefined, {
      dialog: true,
      publishing: true,
      choice: "leave",
    });
    expect(await siteSwitch.switches.saveAgain({ agreed: new Set(["dialog"]) })).toEqual({
      agreed: new Set(["dialog", "publishing-netlify"]),
    });
    expect(order).toContain("ask: publishing-netlify");
  });

  // Each after the version reads are stopped, as in the first test.
  it("asks before unsaved changes are lost, and pictures nothing the file lacks (#3018)", async () => {
    const jpeg = async () => new Uint8Array([0xff, 0xd8]);
    const path = "/sites/a.wforge";
    const kept = setUp(path, jpeg, undefined, { flush: "not-saved", choice: "stay" });
    expect(await kept.siteSwitch.switches.beforeSwitch()).toBe("stay");
    // The window's "Opening…" notice hides under the question (#1788).
    // Answered, what the person was at before is up again (#3162).
    expect(kept.order.slice(1)).toEqual([
      "flush",
      "project:asking-unsaved",
      "ask: unsaved",
      "project:asking",
    ]);

    const left = setUp(path, jpeg, undefined, { flush: "not-saved", choice: "leave" });
    expect(await left.siteSwitch.switches.beforeSwitch()).toBe("left-unsaved");
    expect(left.order.slice(1)).toEqual([
      "flush",
      "project:asking-unsaved",
      "ask: unsaved",
      "project:chosen",
    ]);
  });

  it("asks about a publish under way once, the site saved, and takes no picture (#3178)", async () => {
    const jpeg = vi.fn(async () => new Uint8Array([0xff, 0xd8]));
    const publishing = { choice: "leave", publishing: true } as const;
    const { siteSwitch, order } = setUp("/sites/a.wforge", jpeg, undefined, publishing);
    const left = await siteSwitch.switches.beforeSwitch();
    expect(left).toEqual({ agreed: new Set(["publishing-netlify"]) });
    expect(order.slice(1)).toEqual([
      "flush",
      "project:asking-unsaved",
      "ask: publishing-netlify",
      "project:chosen",
    ]);
    // Nor as the window closes.
    await siteSwitch.takePicture();
    expect(jpeg).not.toHaveBeenCalled();
    // Once the new site is made: saved again, and asked nothing more.
    order.length = 0;
    expect(await siteSwitch.switches.saveAgain(left)).toEqual(left);
    expect(order).toEqual(["stop reading versions", "flush"]);
  });

  it("asks about changes that then can't be saved, though a publish was let go (#3178)", async () => {
    const { siteSwitch } = setUp("/sites/a.wforge", async () => undefined, undefined, {
      flush: "not-saved",
      choice: "leave",
      publishing: true,
    });
    const agreed = new Set(["publishing-netlify"] as const);
    expect(await siteSwitch.switches.saveAgain({ agreed })).toBe("left-unsaved");
  });

  it("drops the switch that waited while it asked, once the person keeps working (#3018)", async () => {
    const unsaved = { flush: "not-saved", choice: "stay" } as const;
    const { siteSwitch, askUnsaved } = setUp(
      "/a.wforge",
      async () => undefined,
      undefined,
      unsaved,
    );
    const { beforeSwitch, queue } = siteSwitch.switches;
    const handOver = () => queue.run<LeaveAnswer | "dropped">(beforeSwitch, () => "dropped");

    // A site double-clicked twice.
    expect(await Promise.all([handOver(), handOver()])).toEqual(["stay", "dropped"]);
    expect(askUnsaved).toHaveBeenCalledOnce();

    // Asked for after that, it's a new wish: saved and asked afresh.
    expect(await handOver()).toBe("stay");
    expect(askUnsaved).toHaveBeenCalledTimes(2);
  });

  it("goes on without asking when the window doesn't answer, as nobody knows (#3018)", async () => {
    const hung = setUp("/sites/a.wforge", async () => undefined, undefined, { flush: "no-answer" });
    expect(await hung.siteSwitch.leaveSite()).toBe("go");
    expect(hung.order).toEqual(["stop reading versions", "flush"]);
  });

  it("goes on without a thumbnail when there is none or capturing fails", async () => {
    const none = setUp("/sites/a.wforge", async () => undefined);
    await none.siteSwitch.leaveSite();
    expect(none.saveThumbnail).not.toHaveBeenCalled();

    const failing = setUp("/sites/a.wforge", async () => {
      throw new Error("window gone");
    });
    await expect(failing.siteSwitch.leaveSite()).resolves.toBe("go");
  });

  it("goes on without a thumbnail when a hung renderer never answers the capture (#121)", async () => {
    const hung = setUp("/sites/a.wforge", () => new Promise(() => undefined), 10);

    await expect(hung.siteSwitch.leaveSite()).resolves.toBe("go");
    expect(hung.saveThumbnail).not.toHaveBeenCalled();
  });

  it("gives up a picture it stopped waiting for, and no picture taken in time (#2129)", async () => {
    const signals: AbortSignal[] = [];
    const late = setUp(
      "/sites/a.wforge",
      (signal) => {
        signals.push(signal);
        return new Promise(() => undefined);
      },
      10,
    );
    await late.siteSwitch.leaveSite();
    expect(signals[0]?.aborted).toBe(true);

    const jpeg = new Uint8Array([0xff, 0xd8]);
    const inTime = setUp("/sites/a.wforge", async (signal) => {
      signals.push(signal);
      return jpeg;
    });
    await inTime.siteSwitch.leaveSite();
    expect(inTime.saveThumbnail).toHaveBeenCalledWith("/sites/a.wforge", jpeg);
    expect(signals[1]?.aborted).toBe(false);
  });

  it("gives every switch of site the same save first and the same queue (#1778)", async () => {
    const { siteSwitch, order } = setUp("/sites/a.wforge", async () => undefined);
    const { switches } = siteSwitch;

    // The same object each time it's read, so every switch shares one queue.
    expect(siteSwitch.switches.queue).toBe(switches.queue);
    await switches.beforeSwitch();
    expect(order).toEqual(["stop reading versions", "flush"]);
  });

  it("tells the window a file is chosen, or that main asks again, and nothing without one (#1788)", () => {
    const told: string[] = [];
    const withWindow = createSiteSwitch({
      currentPath: () => undefined,
      publishing: () => false,
      readers: inlineSiteReaders(),
      requestFlush: async () => ({ save: "saved", dialog: false }),
      answers: () => true,
      question: { ask: async () => new Set() },
      capture: async () => undefined,
      recent: { saveThumbnail: async () => undefined },
      pageReplaced: () => undefined,
      tellWindow: (event) => told.push(event.channel),
    });
    withWindow.switches.chosen();
    withWindow.switches.asking();
    expect(told).toEqual(["project:chosen", "project:asking"]);

    const { siteSwitch } = setUp(undefined, async () => undefined);
    expect(() => {
      siteSwitch.switches.chosen();
      siteSwitch.switches.asking();
    }).not.toThrow();
  });

  it("tells the window only the project's events, never another channel (#1788)", () => {
    type Told = Parameters<NonNullable<SiteSwitchOptions["tellWindow"]>>[0];
    expectTypeOf<Told["channel"]>().toEqualTypeOf<
      "project:chosen" | "project:asking" | "project:asking-unsaved"
    >();
    const tellWindow: NonNullable<SiteSwitchOptions["tellWindow"]> = () => undefined;
    // @ts-expect-error: another domain's event isn't the window's to be told here.
    tellWindow(appEvents.flushRequest);
  });

  it("tells the window events that carry nothing, as it sends them with no arguments (#1986)", () => {
    // Over a union of events, sendEvent's arguments are the union of their tuples, so a project
    // event with arguments would compile sent with none. This fails first.
    type Told = Parameters<NonNullable<SiteSwitchOptions["tellWindow"]>>[0];
    expectTypeOf<EventArgs<Told>>().toEqualTypeOf<[]>();
  });
});
