/** What main loads at its first use, never as it starts (#892, #2884): see {@link firstUse}. */
export type FirstUse<T> = {
  /** It, loaded now if it hasn't been. */
  get(): Promise<T>;
  /** It, if it's loaded: for a hook with nothing to do otherwise, such as a site's close. */
  loaded(): T | undefined;
};

/**
 * What `load` gives (an `import()`, and what's made of it), loaded once however many wait for it.
 * They go on in the order they asked. A load that failed isn't kept: the next one tries again.
 */
export function firstUse<T extends object>(load: () => Promise<T>): FirstUse<T> {
  let value: T | undefined;
  let loading: Promise<T> | undefined;
  return {
    get() {
      loading ??= load().then(
        (loaded) => {
          value = loaded;
          return loaded;
        },
        (error: unknown) => {
          loading = undefined;
          throw error;
        },
      );
      return loading;
    },
    loaded: () => value,
  };
}
