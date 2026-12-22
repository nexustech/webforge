/**
 * What came of a key's save for one caller: its own save's result (`own`), or the result of the
 * save it waited on, which another caller made. A caller that waited while the key was forgotten
 * saves nothing: its result is that failed save's, or undefined if it rejected.
 */
type SaveOnceResult<T> =
  | { readonly own: true; readonly result: T }
  | { readonly own: false; readonly result: T | undefined };

/** A save made once per key: see {@link createSaveOnce}. */
export type SaveOnce<T> = {
  /**
   * `save` for `key`, unless a save for it is under way or has worked: then that one's result,
   * waited for. A failure is a result `failed` says is one. One that waited on a failure saves
   * again, unless `key` was forgotten meanwhile: then it saves nothing, with that failure's result.
   */
  run(key: string, save: () => Promise<T>): Promise<SaveOnceResult<T>>;
  /** Forgets `key`'s save, under way or done: the next `run` for it saves anew. */
  forget(key: string): void;
};

/**
 * A save made once per key, as the version saved before an assistant's or an AI app's first change
 * is (S20): the callers asking at once all wait for the one save.
 *
 * - **A failed save forgets itself,** one that rejects too, so the next caller saves again, and
 *   so does each caller that waited on it: it saves itself, or waits on the save another of them
 *   has started (#2557). A rejection reaches only the caller whose save it was.
 * - **Only while it is still the key's.** A save that `forget` let go of while it ran, and that
 *   then fails, leaves the save that has taken its place.
 * - **A caller that waited while the key was forgotten saves nothing** when the save it waited on
 *   fails: the key's next save is for whoever asks after `forget`, as a new conversation's first
 *   change is.
 *
 * Each caller saves at most once, so a caller waiting on failures ends: each failure it finds is
 * a save of another caller's, which has returned.
 */
export function createSaveOnce<T extends NonNullable<unknown>>(
  failed: (result: T) => boolean,
): SaveOnce<T> {
  const saves = new Map<string, Promise<T>>();
  /** How many times each key has been forgotten: a waiter from before saves nothing. */
  const forgets = new Map<string, number>();
  return {
    run: async (key, save) => {
      const asked = forgets.get(key) ?? 0;
      for (let pending = saves.get(key); pending !== undefined; pending = saves.get(key)) {
        // A rejection is a failure here: the caller whose save it was hears of it.
        const result = await pending.catch(() => undefined);
        if (result !== undefined && !failed(result)) return { own: false, result };
        if ((forgets.get(key) ?? 0) !== asked) return { own: false, result };
      }
      const saving = save();
      saves.set(key, saving);
      // Before any caller's wait goes on, so each finds the key's save as it is then.
      const forgotten = () => {
        if (saves.get(key) === saving) saves.delete(key);
      };
      void saving.then((result) => {
        if (failed(result)) forgotten();
      }, forgotten);
      return { own: true, result: await saving };
    },
    forget: (key) => {
      saves.delete(key);
      forgets.set(key, (forgets.get(key) ?? 0) + 1);
    },
  };
}
