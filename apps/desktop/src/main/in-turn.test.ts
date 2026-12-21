import { describe, expect, it } from "vitest";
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
