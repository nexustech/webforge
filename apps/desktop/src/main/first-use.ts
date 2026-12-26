import { onceUntilFailure } from "@webforge/pipeline/light";

/**
 * What main loads at its first use, never as it starts (#892, #2884): see {@link firstUse}. All that
 * waits for a load is in one queue, whichever way it asked, and goes on in the order it asked.
 */
export type FirstUse<T> = {
  /** It, loaded now if it hasn't been. */
  get(): Promise<T>;
  /** It, if it's loaded: for a hook with nothing to do otherwise, such as a site's close. */
  loaded(): T | undefined;
  /** What `work` makes of it: at once if it's loaded, else once it is, loaded now if need be. */
  run<R>(work: (part: T) => R | Promise<R>): R | Promise<R>;
  /**
   * `work`, as `run` does it, but only if something has asked for it: for the end of what was asked
   * for. It loads nothing itself, and does nothing if a load under way fails.
   */
  runIfAsked(work: (part: T) => void): void;
};

/**
 * What `load` gives (an `import()`, and what's made of it), loaded once however many wait for it.
 * A load that failed isn't kept: the next one tries again.
 */
export function firstUse<T>(load: () => Promise<T>): FirstUse<T> {
  const once = onceUntilFailure(load);
  let made: { readonly part: T } | undefined;
  /** The load under way, which is the queue: what waits on it goes on in the order it asked. */
  let loading: Promise<T> | undefined;

  const get = () => {
    const asked = once();
    if (made === undefined && asked !== loading) {
      loading = asked;
      // First in the queue, so nothing asked for from now on goes ahead of what waits.
      asked.then(
        (part) => {
          made = { part };
        },
        () => {
          if (loading === asked) loading = undefined;
        },
      );
    }
    return asked;
  };

  return {
    get,
    loaded: () => made?.part,
    run: (work) => (made === undefined ? get().then(work) : work(made.part)),
    runIfAsked: (work) => {
      if (made !== undefined) work(made.part);
      // Its failure is for those who asked for it.
      else void loading?.then(work, () => undefined);
    },
  };
}
