import { act } from "@testing-library/react";
import { onTestFinished } from "vitest";

/** The {@link fakeResizeObservers} of a test: resizes it tells of, and what's watched. */
export type FakeResizeObservers = {
  /** Tells each observer watching `target` that it was resized, as the browser would. */
  resize(target: Element): void;
  /** Whether any observer is watching `target`. */
  watching(target: Element): boolean;
};

/**
 * Stands in for `ResizeObserver` until the test ends: happy-dom's never calls back, as it lays
 * nothing out. As a browser's, an observer tells of an element once as it starts watching it (at
 * once, where a browser waits for its next frame), and no more after `unobserve` or `disconnect`.
 * Call it in the test, not in a hook outside it.
 */
export function fakeResizeObservers(): FakeResizeObservers {
  const observers = new Set<FakeObserver>();
  class FakeObserver {
    readonly targets = new Set<Element>();
    constructor(readonly callback: ResizeObserverCallback) {
      observers.add(this);
    }
    observe(target: Element) {
      this.targets.add(target);
      this.tell(target);
    }
    unobserve(target: Element) {
      this.targets.delete(target);
    }
    disconnect() {
      this.targets.clear();
      observers.delete(this);
    }
    tell(target: Element) {
      this.callback([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver);
    }
  }
  const real = globalThis.ResizeObserver;
  globalThis.ResizeObserver = FakeObserver as unknown as typeof ResizeObserver;
  onTestFinished(() => {
    globalThis.ResizeObserver = real;
  });
  return {
    resize(target) {
      act(() => {
        for (const observer of observers) {
          if (observer.targets.has(target)) observer.tell(target);
        }
      });
    },
    watching: (target) => [...observers].some((observer) => observer.targets.has(target)),
  };
}
