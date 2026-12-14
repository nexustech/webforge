import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HistoryCommand } from "../canvas-engine.js";
import { deferredCommands } from "./deferred-commands.js";

describe("deferredCommands (#146)", () => {
  let ran: HistoryCommand[];
  let pending: boolean;
  let settled: boolean;
  const setup = () =>
    deferredCommands(
      (command) => {
        ran.push(command);
        return true;
      },
      () => {
        const had = pending;
        pending = false;
        return had;
      },
      () => settled,
      500,
    );
  const microtasks = () => new Promise<void>((resolve) => queueMicrotask(resolve));

  beforeEach(() => {
    vi.useFakeTimers();
    ran = [];
    pending = false;
    settled = true;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("runs a command at once when no rich text is waiting to be sent", () => {
    const commands = setup();

    expect(commands.run("undo")).toBe(true);

    expect(ran).toEqual(["undo"]);
  });

  it("holds Undo back until the pending keystrokes' edit is recorded", async () => {
    const commands = setup();
    pending = true;

    expect(commands.run("undo")).toBe(true);
    expect(ran).toEqual([]);
    commands.edited();
    await microtasks();

    expect(ran).toEqual(["undo"]);
  });

  it("runs Undo and Redo pressed meanwhile after it, in order", async () => {
    const commands = setup();
    pending = true;

    commands.run("undo");
    commands.run("undo");
    commands.run("redo");
    expect(ran).toEqual([]);
    commands.edited();
    await microtasks();

    expect(ran).toEqual(["undo", "undo", "redo"]);
  });

  it("waits on while an earlier batch of keystrokes arrives before the last one", async () => {
    const commands = setup();
    pending = true;
    commands.run("undo");

    // The batch Puck had already let go arrives first: the last keystrokes are still on their way.
    settled = false;
    commands.edited();
    await microtasks();
    expect(ran).toEqual([]);
    // Then the last keystrokes: the text is all there, and the Undo takes it all back.
    settled = true;
    commands.edited();
    await microtasks();

    expect(ran).toEqual(["undo"]);
  });

  it("runs an action (Alt+Enter's split) after the pending keystrokes too, in order with Undo", async () => {
    const commands = setup();
    const split = vi.fn(() => ran.push("redo"));
    pending = true;

    commands.whenSent(split);
    commands.run("undo");
    expect(split).not.toHaveBeenCalled();
    commands.edited();
    await microtasks();

    expect(ran).toEqual(["redo", "undo"]);
    // With nothing pending, it runs at once.
    commands.whenSent(split);
    expect(split).toHaveBeenCalledTimes(2);
  });

  it("leaves an action held back while a batch runs to its own send, though edited() came twice in the tick (#2460)", async () => {
    const commands = setup();
    // What ran, by name: these hold back actions, not Undo or Redo.
    const order: string[] = [];
    pending = true;
    commands.whenSent(() => {
      order.push("first");
      // More keystrokes are on their way: this waits for their edit, not for the batch now running.
      pending = true;
      commands.whenSent(() => order.push("second"));
    });

    // Two edits recorded in one tick (a drop's copy and a recorded edit, say): two microtasks.
    commands.edited();
    commands.edited();
    await microtasks();
    await microtasks();
    expect(order).toEqual(["first"]);

    // Its own edit runs it.
    commands.edited();
    await microtasks();
    expect(order).toEqual(["first", "second"]);
  });

  it("runs that held action once, after the first, at its timeout if its own edit never comes (#2460)", async () => {
    const commands = setup();
    // What ran, by name: these hold back actions, not Undo or Redo.
    const order: string[] = [];
    pending = true;
    commands.whenSent(() => {
      order.push("first");
      pending = true;
      commands.whenSent(() => order.push("second"));
    });
    commands.edited();
    commands.edited();
    await microtasks();
    await microtasks();
    expect(order).toEqual(["first"]);

    // No edit of its own: it waits out its timeout, 500 ms here (RICH_TEXT_FLUSH_TIMEOUT_MS in
    // the engine), from when it was held.
    vi.advanceTimersByTime(499);
    expect(order).toEqual(["first"]);
    vi.advanceTimersByTime(1);
    expect(order).toEqual(["first", "second"]);
    // And only then: nothing left to run it again.
    vi.advanceTimersByTime(1_000);
    commands.edited();
    await microtasks();
    expect(order).toEqual(["first", "second"]);
  });

  it("never holds Esc back", () => {
    const commands = setup();
    pending = true;

    commands.run("undo");
    commands.run("cancel");

    expect(ran).toEqual(["cancel"]);
  });

  it("runs what it holds back after the timeout if no edit comes", () => {
    const commands = setup();
    pending = true;
    commands.run("undo");

    vi.advanceTimersByTime(499);
    expect(ran).toEqual([]);
    vi.advanceTimersByTime(1);

    expect(ran).toEqual(["undo"]);
  });

  it("runs after the timeout too when the text never seems to arrive", async () => {
    const commands = setup();
    pending = true;
    settled = false;
    commands.run("undo");
    commands.edited();
    await microtasks();

    vi.advanceTimersByTime(500);

    expect(ran).toEqual(["undo"]);
  });

  it("drops what it holds back when disposed", async () => {
    const commands = setup();
    pending = true;
    commands.run("undo");

    commands.dispose();
    commands.edited();
    await microtasks();
    vi.advanceTimersByTime(1000);

    expect(ran).toEqual([]);
  });
});

describe("deferredCommands when a held action throws (#2437)", () => {
  /** What ran, in order: the commands, then the names of the actions. */
  let ran: string[];
  let pending: boolean;
  /** The commands whose run throws, as an Undo that fails would. */
  let failing: Set<HistoryCommand>;
  const setup = () =>
    deferredCommands(
      (command) => {
        if (failing.has(command)) throw new Error(`${command} failed`);
        ran.push(command);
        return true;
      },
      () => {
        const had = pending;
        pending = false;
        return had;
      },
      () => true,
      500,
    );
  const action = (name: string) => () => {
    ran.push(name);
  };
  const failingAction = (name: string) => () => {
    ran.push(name);
    throw new Error(`${name} failed`);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    ran = [];
    pending = false;
    failing = new Set();
  });

  afterEach(() => {
    vi.useRealTimers();
    // The microtask test's queueMicrotask, put back for the tests after it.
    vi.restoreAllMocks();
  });

  it("runs what waits behind a failed Undo, in order, then throws its error", () => {
    const commands = setup();
    failing.add("undo");
    pending = true;
    commands.run("undo");
    commands.whenSent(action("sent"));
    commands.whenSent(action("split"));

    expect(() => vi.advanceTimersByTime(500)).toThrow("undo failed");

    expect(ran).toEqual(["sent", "split"]);
  });

  it("lets a save waiting for held text behind a failed Undo go ahead, and save", async () => {
    const commands = setup();
    const save = vi.fn();
    failing.add("undo");
    pending = true;
    commands.run("undo");
    // As EditorSession.sendHeldText waits for the canvas, and save-triggers then saves.
    const saving = new Promise<void>((resolve) => commands.whenSent(resolve)).then(save);

    expect(() => vi.advanceTimersByTime(500)).toThrow("undo failed");
    // The send's promise settles, then the save: a few microtasks, never a wait for the test's
    // timeout, so without the fix it fails here, naming the save.
    for (let tick = 0; tick < 3; tick++) await Promise.resolve();

    expect(save).toHaveBeenCalledTimes(1);
    await saving;
  });

  it("throws the first error once all have run, and each further one on a tick of its own", () => {
    const commands = setup();
    pending = true;
    commands.whenSent(failingAction("first"));
    commands.whenSent(action("between"));
    commands.whenSent(failingAction("second"));
    commands.whenSent(action("last"));

    expect(() => vi.advanceTimersByTime(500)).toThrow("first failed");
    expect(ran).toEqual(["first", "between", "second", "last"]);
    // Its own report, with its own frames: thrown from a timer of its own, not joined to the first.
    expect(vi.getTimerCount()).toBe(1);
    expect(() => vi.advanceTimersToNextTimer()).toThrow("second failed");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("runs past a throw when the held text's edit arrives too", () => {
    const commands = setup();
    const microtasks: (() => void)[] = [];
    vi.spyOn(globalThis, "queueMicrotask").mockImplementation((task) => {
      microtasks.push(task);
    });
    pending = true;
    commands.whenSent(failingAction("first"));
    commands.whenSent(action("sent"));

    commands.edited();
    expect(microtasks).toHaveLength(1);

    expect(() => microtasks[0]?.()).toThrow("first failed");
    expect(ran).toEqual(["first", "sent"]);
  });

  it("holds an action back while the held ones run, until its own text is sent", () => {
    const commands = setup();
    pending = true;
    commands.whenSent(() => {
      ran.push("outer");
      // More keystrokes are on their way: this waits for them, not for the batch now running.
      pending = true;
      commands.whenSent(action("inner"));
    });

    vi.advanceTimersByTime(500);
    expect(ran).toEqual(["outer"]);
    vi.advanceTimersByTime(500);

    expect(ran).toEqual(["outer", "inner"]);
  });
});
