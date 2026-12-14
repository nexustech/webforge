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
});
