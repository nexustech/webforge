import { describe, expect, it } from "vitest";
import { createStore } from "zustand/vanilla";
import { createGenerations } from "./generations.js";

const counter = () => createStore<{ count: number }>(() => ({ count: 0 }));

describe("a store's generations (#2010)", () => {
  it("sets the store through a setter while its generation lasts", () => {
    const store = counter();
    const set = createGenerations(store).setter();
    set({ count: 1 });
    set(({ count }) => ({ count: count + 1 }));
    expect(store.getState().count).toBe(2);
    expect(set.live()).toBe(true);
  });

  it("leaves a setter taken before end() setting nothing", () => {
    const store = counter();
    const generations = createGenerations(store);
    const before = generations.setter();
    generations.end();
    before({ count: 5 });
    expect(store.getState().count).toBe(0);
    expect(before.live()).toBe(false);
  });

  it("sets the store again through a setter taken after end(), as Strict Mode needs", () => {
    const store = counter();
    const generations = createGenerations(store);
    generations.end();
    const after = generations.setter();
    after({ count: 3 });
    expect(store.getState().count).toBe(3);
    expect(after.live()).toBe(true);
  });

  it("replaces a store that holds one value alone while its generation lasts, then nothing (#2499)", () => {
    const store = createStore<readonly string[]>(() => ["Home"]);
    const generations = createGenerations(store);
    const set = generations.setter();
    set.replace(["Home", "About"]);
    expect(store.getState()).toEqual(["Home", "About"]);
    generations.end();
    set.replace([]);
    expect(store.getState()).toEqual(["Home", "About"]);
  });

  it("changes only the keys a change names: the rest of the store survives (#2499)", () => {
    const store = createStore<{ listed: number; editing: string }>(() => ({
      listed: 0,
      editing: "Live",
    }));
    const set = createGenerations(store).setter();
    set({ listed: 2 });
    expect(store.getState()).toEqual({ listed: 2, editing: "Live" });
  });

  it("keeps the latest read's answer: one a later read overtook sets nothing (#2499)", () => {
    const store = counter();
    const reads = createGenerations(store);
    reads.end();
    const first = reads.setter();
    reads.end();
    const second = reads.setter();
    second({ count: 2 });
    first({ count: 1 });
    expect(store.getState().count).toBe(2);
  });
});
