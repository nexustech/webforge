import { describe, expect, it, vi } from "vitest";
import { createTurns } from "./in-turn.js";

describe("jobs that take turns", () => {
  it("runs each after every job asked before it, giving each its own result", async () => {
    const turn = createTurns();
    const ran: string[] = [];
    const { promise: gate, resolve: open } = Promise.withResolvers<void>();
    const first = turn(async () => {
      await gate;
      ran.push("first");
      return 1;
    });
    const second = turn(async () => {
      ran.push("second");
      return 2;
    });
    await Promise.resolve();
    expect(ran).toEqual([]);

    open();
    expect(await Promise.all([first, second])).toEqual([1, 2]);
    expect(ran).toEqual(["first", "second"]);
  });

  it("goes on after a job that fails, which gives its caller the failure", async () => {
    const turn = createTurns();
    const failure = new Error("could not write");
    const failed = turn(async () => {
      throw failure;
    });
    const next = turn(async () => "next");
    await expect(failed).rejects.toBe(failure);
    expect(await next).toBe("next");
  });

  it("answers at once for a job given up on before its turn, which never runs (#2850)", async () => {
    const turn = createTurns();
    const { promise: gate, resolve: open } = Promise.withResolvers<void>();
    const given = new AbortController();
    const giveUp = { signal: given.signal, answer: () => "given up" };
    const waiting = vi.fn(async () => "ran");
    const running = turn(async () => {
      await gate;
      return "ran";
    }, giveUp);
    const dropped = turn(waiting, giveUp);
    const next = turn(async () => "next");
    await Promise.resolve();

    given.abort();
    expect(await dropped).toBe("given up");
    // Given up on already: no turn taken.
    expect(await turn(waiting, giveUp)).toBe("given up");

    // The one under way ends by itself, and the turns go on.
    open();
    expect(await running).toBe("ran");
    expect(await next).toBe("next");
    expect(waiting).not.toHaveBeenCalled();
  });

  it("gives a job's failure to its caller when it could have been given up on", async () => {
    const turn = createTurns();
    const failure = new Error("could not write");
    const giveUp = { signal: new AbortController().signal, answer: () => "given up" };
    const failed = turn(async (): Promise<string> => {
      throw failure;
    }, giveUp);
    await expect(failed).rejects.toBe(failure);
    expect(await turn(async () => "next", giveUp)).toBe("next");
  });

  it("keeps each set's turns to itself", async () => {
    const one = createTurns();
    const other = createTurns();
    const { promise: gate, resolve: open } = Promise.withResolvers<void>();
    const held = one(() => gate);
    expect(await other(async () => "not held")).toBe("not held");
    open();
    await held;
  });
});
