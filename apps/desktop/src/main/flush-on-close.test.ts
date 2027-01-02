import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { projectInternalChannels, type SaveAnswer } from "../shared/ipc/project.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import {
  type ClosableWindow,
  createFlushOnClose,
  SAVE_FIRST_WAIT_MS,
  saveFirst,
} from "./flush-on-close.js";
import { UNWATCHED_CLOSE_STEPS } from "./flush-on-close.test-helper.js";
import { IPC_FAILED } from "./ipc.js";
import type { LeavingChoice, LeavingQuestion } from "./unsaved-question.js";

/** Closing agreed to, at the cost of the latest changes. */
const LEAVE: LeavingChoice = new Set(["unsaved"]);

/** A fake `BrowserWindow` for the close flow: its listeners, by event, and what it was sent. */
function fakeWindow(crashed = false) {
  const listeners = new Map<string, (...args: never[]) => void>();
  const sent: unknown[][] = [];
  const emit = (event: string, ...args: unknown[]) =>
    (listeners.get(event) as ((...given: unknown[]) => void) | undefined)?.(...args);
  const window: ClosableWindow & { close: ReturnType<typeof vi.fn> } = {
    on: (event: string, listener: (...args: never[]) => void) => {
      listeners.set(event, listener);
    },
    close: vi.fn(() => {
      // A real close emits "close" again.
      emit("close", { preventDefault: () => undefined });
    }),
    isDestroyed: () => false,
    webContents: {
      send: (...args: unknown[]) => sent.push(args),
      isCrashed: () => crashed,
      on: (_event, listener) => {
        listeners.set("before-input-event", listener as (...args: never[]) => void);
      },
    },
  };
  /** Windows asks to end the session (`query-session-end`), for `reasons`. */
  const sessionEnds = (reasons: readonly string[] = ["shutdown"]) => {
    const event = { preventDefault: vi.fn(), reasons };
    emit("query-session-end", event);
    return event;
  };
  return { window, sent, emit, sessionEnds };
}

function setUp(
  beforeClose: () => Promise<void> = async () => undefined,
  crashed = false,
  /** What the person answers, asked when the changes aren't saved; `publishing`, for a publish too. */
  askUnsaved: () => Promise<LeavingChoice> = () => Promise.reject(new Error("nothing to ask")),
  timeoutMs = 5_000,
  publishing = () => false,
) {
  const fake = fakeIpc();
  const onClosed = vi.fn();
  const onKept = vi.fn();
  const systemEnding = vi.fn();
  const question: LeavingQuestion = {
    ask: async ({ unsaved, dialog }) =>
      unsaved || dialog || publishing() ? askUnsaved() : new Set(),
    systemEnding,
  };
  const flushOnClose = createFlushOnClose({
    timeoutMs,
    beforeSave: () => undefined,
    onClosed,
    beforeClose,
    question,
    onKept,
  });
  flushOnClose.register(fake.ipc, trustedSender);
  const { window, sent, emit, sessionEnds } = fakeWindow(crashed);
  flushOnClose.install(window);
  const userCloses = () => {
    const event = { preventDefault: vi.fn() };
    emit("close", event);
    return event;
  };
  // The window's answer, from the app's page (#1981): that it has saved, unless said.
  const answer = (id: number, how: SaveAnswer = "saved", dialog = false) =>
    fake.invoke(projectInternalChannels.flushed, id, how, dialog);
  const press = (input: Record<string, unknown>) => {
    const event = { preventDefault: vi.fn() };
    emit("before-input-event", event, {
      type: "keyDown",
      control: false,
      meta: false,
      alt: false,
      shift: false,
      ...input,
    });
    return event;
  };
  return {
    window,
    sent,
    userCloses,
    answer,
    fake,
    onClosed,
    onKept,
    press,
    sessionEnds,
    systemEnding,
    flushOnClose,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createFlushOnClose", () => {
  it("holds the first close back, asks the renderer to save and closes once it has", async () => {
    const { window, sent, userCloses, answer, onClosed } = setUp();

    const event = userCloses();
    expect(event.preventDefault).toHaveBeenCalled();
    expect(sent).toEqual([["app:flush", 1, true]]);
    expect(window.close).not.toHaveBeenCalled();

    await answer(1);
    await vi.advanceTimersByTimeAsync(0);

    expect(window.close).toHaveBeenCalledTimes(1);
    expect(onClosed).toHaveBeenCalledTimes(1);
  });

  it("runs the before-close step after the save, and closes even if it fails", async () => {
    const beforeClose = vi.fn(async () => {
      throw new Error("capture failed");
    });
    const { window, userCloses, answer } = setUp(beforeClose);

    userCloses();
    expect(beforeClose).not.toHaveBeenCalled();
    await answer(1);
    await vi.advanceTimersByTimeAsync(0);

    expect(beforeClose).toHaveBeenCalledTimes(1);
    expect(window.close).toHaveBeenCalledTimes(1);
  });

  it("closes anyway when the renderer doesn't answer within 5 s", async () => {
    const { window, userCloses } = setUp();

    userCloses();
    await vi.advanceTimersByTimeAsync(4_999);
    expect(window.close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(window.close).toHaveBeenCalledTimes(1);
  });

  it("closes a crashed renderer's window at once, without asking it to save (#121)", async () => {
    const beforeClose = vi.fn(async () => undefined);
    const { window, sent, userCloses, onClosed } = setUp(beforeClose, true);

    userCloses();
    await vi.advanceTimersByTimeAsync(0);

    expect(sent).toEqual([]);
    expect(beforeClose).toHaveBeenCalledTimes(1);
    expect(window.close).toHaveBeenCalledTimes(1);
    expect(onClosed).toHaveBeenCalledTimes(1);
  });

  it("ignores answers for other requests and from other frames", async () => {
    const { window, userCloses, answer, fake } = setUp();
    userCloses();

    await answer(2);
    await expect(
      fake.invokeFrom("https://example.com/", projectInternalChannels.flushed, 1, "saved"),
    ).rejects.toThrow(IPC_FAILED);
    // A request the contract refuses, sent as it is.
    await expect(fake.invokeRaw(projectInternalChannels.flushed, 1)).rejects.toThrow(IPC_FAILED);
    await vi.advanceTimersByTimeAsync(0);

    expect(window.close).not.toHaveBeenCalled();
  });

  it("asks the renderer to save on Ctrl+S and Cmd+S, even from inside the canvas", () => {
    const { sent, press } = setUp();

    expect(press({ key: "s", control: true }).preventDefault).toHaveBeenCalled();
    press({ key: "S", meta: true });
    press({ key: "s" });
    press({ key: "s", control: true, shift: true });
    press({ key: "s", control: true, alt: true });
    press({ key: "s", control: true, type: "keyUp" });
    press({ key: "a", control: true });

    expect(sent).toEqual([
      // The site stays open: not the last save (#3261).
      ["app:flush", 1, false],
      ["app:flush", 2, false],
    ]);
  });
});

describe("createFlushOnClose when Windows ends the session (#2432)", () => {
  it("holds the end back, saves, then closes the window, which quits", async () => {
    const beforeClose = vi.fn(async () => undefined);
    const { window, sent, sessionEnds, answer, onClosed } = setUp(beforeClose);

    expect(sessionEnds().preventDefault).toHaveBeenCalled();
    expect(sent).toEqual([["app:flush", 1, true]]);
    expect(window.close).not.toHaveBeenCalled();

    await answer(1);
    await vi.advanceTimersByTimeAsync(0);

    expect(window.close).toHaveBeenCalledTimes(1);
    expect(onClosed).toHaveBeenCalledTimes(1);
    // No Recent picture while Windows waits.
    expect(beforeClose).not.toHaveBeenCalled();
    // One save: the close that follows finds it done.
    expect(sent).toHaveLength(1);
  });

  it("holds the end back no longer than the save's 5 s, then closes whatever the save's state", async () => {
    const { window, sessionEnds } = setUp();

    sessionEnds();
    await vi.advanceTimersByTimeAsync(4_999);
    expect(window.close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(window.close).toHaveBeenCalledTimes(1);
  });

  it("starts the save, without holding back, an end Windows won't wait for", () => {
    const { sent, sessionEnds } = setUp();

    expect(sessionEnds(["critical", "shutdown"]).preventDefault).not.toHaveBeenCalled();
    expect(sent).toEqual([["app:flush", 1, true]]);
  });

  it("stops what the last save would wait behind before asking for it (#2751)", () => {
    const { window, sent, emit } = fakeWindow();
    const sentFirst: number[] = [];
    const flushOnClose = createFlushOnClose({
      ...UNWATCHED_CLOSE_STEPS,
      beforeSave: () => sentFirst.push(sent.length),
    });
    flushOnClose.register(fakeIpc().ipc, trustedSender);
    flushOnClose.install(window);

    emit("close", { preventDefault: vi.fn() });

    expect(sentFirst).toEqual([0]);
    expect(sent).toEqual([["app:flush", 1, true]]);
  });

  it("saves each open window before the end, every one asked once", async () => {
    const fake = fakeIpc();
    const onClosed = vi.fn();
    const flushOnClose = createFlushOnClose({
      ...UNWATCHED_CLOSE_STEPS,
      timeoutMs: 5_000,
      onClosed,
    });
    flushOnClose.register(fake.ipc, trustedSender);
    const first = fakeWindow();
    const second = fakeWindow();
    flushOnClose.install(first.window);
    flushOnClose.install(second.window);

    // Windows asks every top-level window.
    first.sessionEnds();
    second.sessionEnds();
    expect(first.sent).toEqual([["app:flush", 1, true]]);
    expect(second.sent).toEqual([["app:flush", 2, true]]);

    await fake.invoke(projectInternalChannels.flushed, 1, "saved", false);
    await fake.invoke(projectInternalChannels.flushed, 2, "saved", false);
    await vi.advanceTimersByTimeAsync(0);
    expect(first.window.close).toHaveBeenCalledTimes(1);
    expect(second.window.close).toHaveBeenCalledTimes(1);
  });

  it("keeps a close that comes during the end's save waiting for it, with no second save", async () => {
    const { window, sent, sessionEnds, userCloses, answer } = setUp();

    sessionEnds();
    expect(userCloses().preventDefault).toHaveBeenCalled();
    expect(sent).toHaveLength(1);

    await answer(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(window.close).toHaveBeenCalledTimes(1);
  });

  it("closes the window, and lets a later close through, when asking the renderer fails", async () => {
    const { window, sessionEnds, userCloses } = setUp();
    // Sending to a renderer that has gone throws, and the save is then rejected.
    window.webContents.send = () => {
      throw new Error("Render frame was disposed");
    };

    sessionEnds();
    await vi.advanceTimersByTimeAsync(0);

    expect(window.close).toHaveBeenCalledTimes(1);
    expect(userCloses().preventDefault).not.toHaveBeenCalled();
  });

  it("doesn't save again for an end that comes after the window's close has saved", async () => {
    const { sent, sessionEnds, userCloses, answer } = setUp();

    userCloses();
    await answer(1);
    await vi.advanceTimersByTimeAsync(0);
    sessionEnds();

    expect(sent).toHaveLength(1);
  });
});

describe("createFlushOnClose when the latest changes can't be saved (#3018)", () => {
  /** Lets what's already settled run. */
  const settle = () => vi.advanceTimersByTimeAsync(0);

  it("keeps the window when the person keeps working, and saves and asks afresh at the next close", async () => {
    const beforeClose = vi.fn(async () => undefined);
    const ask = vi.fn(async (): Promise<LeavingChoice> => "stay");
    const { window, sent, userCloses, answer, onKept, onClosed } = setUp(beforeClose, false, ask);

    userCloses();
    await answer(1, "not-saved");
    await settle();

    expect(ask).toHaveBeenCalledOnce();
    expect(window.close).not.toHaveBeenCalled();
    expect(onClosed).not.toHaveBeenCalled();
    expect(onKept).toHaveBeenCalledOnce();

    expect(userCloses().preventDefault).toHaveBeenCalled();
    expect(sent).toHaveLength(2);
    await answer(2, "not-saved");
    await settle();
    expect(ask).toHaveBeenCalledTimes(2);

    // Saved at last: nothing is asked, and the window goes.
    userCloses();
    await answer(3);
    await settle();
    expect(ask).toHaveBeenCalledTimes(2);
    expect(beforeClose).toHaveBeenCalledOnce();
    expect(window.close).toHaveBeenCalledOnce();
  });

  it("closes without them when the person says so, with no Recent picture of what the file lacks", async () => {
    const beforeClose = vi.fn(async () => undefined);
    const { window, userCloses, answer, onClosed, onKept } = setUp(
      beforeClose,
      false,
      async () => LEAVE,
    );

    userCloses();
    await answer(1, "not-saved");
    await settle();

    expect(window.close).toHaveBeenCalledOnce();
    expect(onClosed).toHaveBeenCalledOnce();
    expect(onKept).not.toHaveBeenCalled();
    expect(beforeClose).not.toHaveBeenCalled();
  });

  it("asks once for a second close, or a session's end, that comes while it asks", async () => {
    const choice = Promise.withResolvers<LeavingChoice>();
    const ask = vi.fn(() => choice.promise);
    const { window, sent, userCloses, answer, sessionEnds } = setUp(undefined, false, ask);

    userCloses();
    // While it saves: a second close can't cut that save off.
    expect(userCloses().preventDefault).toHaveBeenCalled();
    await answer(1, "not-saved");
    await settle();
    expect(userCloses().preventDefault).toHaveBeenCalled();
    expect(sessionEnds().preventDefault).toHaveBeenCalled();

    expect(ask).toHaveBeenCalledOnce();
    expect(sent).toHaveLength(1);
    choice.resolve(LEAVE);
    await settle();
    expect(window.close).toHaveBeenCalledOnce();
  });

  it("holds Windows' end back and asks, and asks afresh at the next end", async () => {
    const choices: LeavingChoice[] = ["stay", LEAVE];
    const ask = vi.fn(async () => choices.shift() ?? "stay");
    const { window, sent, sessionEnds, answer, onKept } = setUp(undefined, false, ask);

    expect(sessionEnds().preventDefault).toHaveBeenCalled();
    await answer(1, "not-saved");
    await settle();
    expect(window.close).not.toHaveBeenCalled();
    expect(onKept).toHaveBeenCalledOnce();

    expect(sessionEnds().preventDefault).toHaveBeenCalled();
    expect(sent).toHaveLength(2);
    await answer(2, "not-saved");
    await settle();
    expect(ask).toHaveBeenCalledTimes(2);
    expect(window.close).toHaveBeenCalledOnce();
  });

  it("asks about a publish once the changes are saved and the Recent picture is taken, or fails (#3178)", async () => {
    const pictures = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    let taken = 0;
    const beforeClose = vi.fn(async () => pictures[taken++]?.promise);
    const choices: LeavingChoice[] = ["stay", LEAVE];
    const ask = vi.fn(async () => choices.shift() ?? "stay");
    const { window, userCloses, answer, onKept } = setUp(
      beforeClose,
      false,
      ask,
      undefined,
      () => true,
    );

    userCloses();
    await settle();
    expect(ask).not.toHaveBeenCalled();
    await answer(1);
    await settle();
    // Nothing waits between the answer and the close: a publish would go on meanwhile.
    expect(beforeClose).toHaveBeenCalledOnce();
    expect(ask).not.toHaveBeenCalled();
    pictures[0]?.resolve();
    await settle();
    expect(ask).toHaveBeenCalledOnce();
    expect(onKept).toHaveBeenCalledOnce();
    expect(window.close).not.toHaveBeenCalled();

    userCloses();
    await answer(2);
    pictures[1]?.reject(new Error("no picture"));
    await settle();
    expect(ask).toHaveBeenCalledTimes(2);
    expect(window.close).toHaveBeenCalledOnce();
  });

  it("says the system is ending before it saves, also while it asks (#3178)", async () => {
    const { sessionEnds, systemEnding, userCloses, sent } = setUp();
    systemEnding.mockImplementation(() => expect(sent).toEqual([]));
    sessionEnds();
    expect(systemEnding).toHaveBeenCalledOnce();

    const asking = setUp(undefined, false, () => new Promise(() => undefined));
    asking.userCloses();
    expect(asking.systemEnding).not.toHaveBeenCalled();
    asking.sessionEnds();
    expect(asking.systemEnding).toHaveBeenCalledOnce();
    userCloses();
  });

  it("asks when the save blocked main past the wait before it failed, as a locked file does", async () => {
    // Real timers: only they run late once main is free again.
    vi.useRealTimers();
    const ask = vi.fn(async (): Promise<LeavingChoice> => "stay");
    const { window, userCloses, answer } = setUp(undefined, false, ask, 200);

    userCloses();
    const blockedUntil = performance.now() + 300;
    while (performance.now() < blockedUntil);
    // Main's overdue timers run before the window's answer can come.
    await new Promise((resolve) => setTimeout(resolve, 1));
    expect(window.close).not.toHaveBeenCalled();
    await answer(1, "not-saved");

    await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce());
    expect(window.close).not.toHaveBeenCalled();
  });

  it("doesn't ask when the renderer doesn't answer or has crashed, as nobody knows", async () => {
    const ask = vi.fn(async (): Promise<LeavingChoice> => "stay");
    const hung = setUp(undefined, false, ask);
    hung.userCloses();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(hung.window.close).toHaveBeenCalledOnce();

    const crashed = setUp(undefined, true, ask);
    crashed.userCloses();
    await settle();
    expect(crashed.window.close).toHaveBeenCalledOnce();
    expect(ask).not.toHaveBeenCalled();
  });

  it("tells what asked for the save how it went, waiting as long as it says", async () => {
    const { window, answer, flushOnClose } = setUp();
    const asked = flushOnClose.requestFrom(() => window);
    expect(await flushOnClose.requestFrom(() => undefined)()).toBe("no-answer");

    const saved = asked();
    const notSaved = asked();
    await answer(1);
    await answer(2, "not-saved");
    expect(await saved).toBe("saved");
    expect(await notSaved).toBe("not-saved");

    const settled = vi.fn();
    void saveFirst(asked).then(settled);
    await vi.advanceTimersByTimeAsync(SAVE_FIRST_WAIT_MS - 1);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledExactlyOnceWith("no-answer");
    expect(await saveFirst(async () => "not-saved")).toBe("not-saved");
    expect(await saveFirst(async () => "saved")).toBeUndefined();
  });

  it("asks about an open dialog's changes at once, with no picture, and keeps the window for them (#3244)", async () => {
    const beforeClose = vi.fn(async () => undefined);
    const ask = vi.fn(async (): Promise<LeavingChoice> => "stay");
    const { window, userCloses, sessionEnds, answer, onKept } = setUp(beforeClose, false, ask);

    userCloses();
    await answer(1, "saved", true);
    await settle();
    expect(ask).toHaveBeenCalledOnce();
    expect(onKept).toHaveBeenCalledOnce();

    // Windows shutting down is held for them too (product owner, 2 Jan 2027).
    expect(sessionEnds().preventDefault).toHaveBeenCalled();
    await answer(2, "saved", true);
    await settle();
    expect(ask).toHaveBeenCalledTimes(2);
    expect(window.close).not.toHaveBeenCalled();
    expect(beforeClose).not.toHaveBeenCalled();

    // Finished in the dialog since: nothing to ask.
    userCloses();
    await answer(3);
    await settle();
    expect(ask).toHaveBeenCalledTimes(2);
    expect(window.close).toHaveBeenCalledOnce();
  });

  it("stops nothing that leaves the site open for a dialog's changes (#3244)", async () => {
    const { window, answer, flushOnClose, press } = setUp();
    const published = saveFirst(flushOnClose.requestFrom(() => window));
    await answer(1, "saved", true);
    expect(await published).toBeUndefined();

    // Ctrl+S: its question would fail the test.
    press({ key: "s", control: true });
    await answer(2, "saved", true);
    await settle();
    expect(window.close).not.toHaveBeenCalled();
  });

  it("says what a dialog holds to what closes the site, and that nobody knows without a window (#3244)", async () => {
    const { window, answer, flushOnClose, sent } = setUp();
    const asked = flushOnClose.requestLastFrom(() => window)();
    expect(sent).toEqual([["app:flush", 1, true]]);
    await answer(1, "saved", true);
    expect(await asked).toEqual({ save: "saved", dialog: true });
    expect(await flushOnClose.requestLastFrom(() => undefined)()).toEqual({
      save: "no-answer",
      dialog: false,
    });
  });

  it("knows whether the page shown answers: not before it says so, nor once the next one loads (#3244)", async () => {
    const { fake, flushOnClose } = setUp();
    const says = () => fake.invoke(projectInternalChannels.answersFlush);
    expect(flushOnClose.answers()).toBe(false);
    await says();
    expect(flushOnClose.answers()).toBe(true);
    flushOnClose.page.loading();
    expect(flushOnClose.answers()).toBe(false);
    await says();
    flushOnClose.page.gone();
    expect(flushOnClose.answers()).toBe(false);
  });
});
