import { describe, expect, it, vi } from "vitest";
import { setFailureLog } from "../log.js";
import { disposers } from "./disposers.js";

describe("disposers (#1973)", () => {
  it("runs what was added newest first, and gives back what it's given", () => {
    const ran: string[] = [];
    const { add, dispose } = disposers();
    const first = () => ran.push("first");
    expect(add(first)).toBe(first);
    add(() => ran.push("second"));
    add(() => ran.push("third"));
    dispose();
    expect(ran).toEqual(["third", "second", "first"]);
  });

  it("runs the rest when one throws, then throws the first error", () => {
    const ran: string[] = [];
    const { add, dispose } = disposers();
    add(() => ran.push("first"));
    add(() => {
      throw new Error("second");
    });
    add(() => {
      throw new Error("third");
    });
    add(() => ran.push("fourth"));
    const log = vi.fn(async () => null);
    setFailureLog(log);
    expect(() => dispose()).toThrow("third");
    expect(ran).toEqual(["fourth", "first"]);
    // The first is thrown; the rest are logged by their code, not lost.
    expect(log).toHaveBeenCalledWith("dispose", "Error");
    setFailureLog(undefined);
  });

  it("starts with the removers it's given, as if added in that order", () => {
    const ran: string[] = [];
    const { add, dispose } = disposers(
      () => ran.push("first"),
      () => ran.push("second"),
    );
    add(() => ran.push("third"));
    dispose();
    expect(ran).toEqual(["third", "second", "first"]);
  });

  it("does nothing the second time", () => {
    let runs = 0;
    const { add, dispose } = disposers();
    add(() => {
      runs += 1;
    });
    dispose();
    dispose();
    expect(runs).toBe(1);
  });
});
