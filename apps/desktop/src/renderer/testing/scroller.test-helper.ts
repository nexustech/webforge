import { onTestFinished } from "vitest";

/** What {@link measuredScrollers} gives an element it measures: read each time it's asked. */
export type ScrollerSize = {
  /** How much it holds. */
  readonly scrollHeight: number;
  /** How tall it's drawn. */
  readonly clientHeight: number;
};

/** A property's descriptor where an element inherits it from, as happy-dom defines it. */
function inherited(name: string): PropertyDescriptor {
  for (let at: object | null = HTMLElement.prototype; at !== null; at = Object.getPrototypeOf(at)) {
    const found = Object.getOwnPropertyDescriptor(at, name);
    if (found !== undefined) return found;
  }
  throw new Error(`happy-dom has no ${name}`);
}

/**
 * Until the test ends, gives each element `which` picks the measures `size` reads for it, from the
 * moment it's drawn (#2663), as happy-dom lays nothing out: its `scrollTop` is kept between its top
 * and its foot, as a browser's is, where happy-dom's keeps any it's given. Other elements keep
 * happy-dom's. Call it in the test, not in a hook outside it.
 */
export function measuredScrollers(
  which: (element: HTMLElement) => boolean,
  size: (element: HTMLElement) => ScrollerSize,
): void {
  const tops = new WeakMap<HTMLElement, number>();
  const furthest = (element: HTMLElement) => {
    const { scrollHeight, clientHeight } = size(element);
    return Math.max(0, scrollHeight - clientHeight);
  };
  const own = {
    scrollHeight: inherited("scrollHeight"),
    clientHeight: inherited("clientHeight"),
    scrollTop: inherited("scrollTop"),
  };
  // HTMLElement's own, if happy-dom gives it any, put back once the test ends.
  const ownBefore = {
    scrollHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight"),
    clientHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight"),
    scrollTop: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollTop"),
  };
  Object.defineProperties(HTMLElement.prototype, {
    scrollHeight: {
      configurable: true,
      get(this: HTMLElement) {
        return which(this) ? size(this).scrollHeight : own.scrollHeight.get?.call(this);
      },
    },
    clientHeight: {
      configurable: true,
      get(this: HTMLElement) {
        return which(this) ? size(this).clientHeight : own.clientHeight.get?.call(this);
      },
    },
    scrollTop: {
      configurable: true,
      get(this: HTMLElement) {
        if (!which(this)) return own.scrollTop.get?.call(this);
        return Math.min(tops.get(this) ?? 0, furthest(this));
      },
      set(this: HTMLElement, value: number) {
        if (!which(this)) {
          own.scrollTop.set?.call(this, value);
          return;
        }
        tops.set(this, Math.max(0, Math.min(value, furthest(this))));
      },
    },
  });
  onTestFinished(() => {
    for (const [name, before] of Object.entries(ownBefore)) {
      if (before === undefined) Reflect.deleteProperty(HTMLElement.prototype, name);
      else Object.defineProperty(HTMLElement.prototype, name, before);
    }
  });
}
