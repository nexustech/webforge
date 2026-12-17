import type { StoreApi } from "zustand/vanilla";

/** A change to a store's state, as its `setState` takes one. */
export type StoreChange<S> = Partial<S> | ((state: S) => Partial<S>);

/** Sets the store for work started in one generation, while that generation lasts. */
type GenerationSetter<S> = {
  (change: StoreChange<S>): void;
  /** Whether the generation the work started in is still the current one. */
  readonly live: () => boolean;
};

/** A store's generations (see {@link createGenerations}). */
export type Generations<S> = {
  /** A setter for work starting now: it sets the store until this generation ends, then nothing. */
  setter(): GenerationSetter<S>;
  /** Ends the current generation: work started in it sets nothing after. */
  end(): void;
};

/**
 * Generations of `store`, for a controller whose work outlives what started it (#2010): each async
 * step sets the store through a setter taken as it starts, and `end()` (a dialog gone, say) leaves
 * every one taken before it setting nothing. Not an end of the store: React's Strict Mode draws a
 * dialog again after letting it go, and work started after `end()` sets the store as before.
 * A dialog that keeps an action's answer in its own state, not a store, tags it with its opening
 * instead: `useOpeningState` (`shell/command-dialog.ts`, #2528).
 */
export function createGenerations<S>(store: StoreApi<S>): Generations<S> {
  let generation = 0;
  return {
    setter() {
      const started = generation;
      const live = () => started === generation;
      const set = (change: StoreChange<S>) => {
        if (live()) store.setState(change);
      };
      return Object.assign(set, { live });
    },
    end() {
      generation += 1;
    },
  };
}
