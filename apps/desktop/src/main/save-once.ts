/** What came of a key's save: its result, and whether the caller's own save gave it. */
type SaveOnceResult<T> = { readonly result: T; readonly own: boolean };

/** A save made once per key: see {@link createSaveOnce}. */
export type SaveOnce<T> = {
  /**
   * `save` for `key`, unless a save for it is under way or has worked: then that one's result,
   * waited for. A failure is a result `failed` says is one.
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
 *   has started (#2557).
 * - **Only while it is still the key's.** A save that `forget` let go of while it ran, and that
 *   then fails, leaves the save that has taken its place.
 *
 * Each caller saves at most once, so a caller waiting on failures ends: each failure it finds is
 * a save of another caller's, which has returned.
 */
export function createSaveOnce<T>(failed: (result: T) => boolean): SaveOnce<T> {
  const saves = new Map<string, Promise<T>>();
  return {
    run: async (key, save) => {
      for (let pending = saves.get(key); pending !== undefined; pending = saves.get(key)) {
        const result = await pending;
        if (!failed(result)) return { result, own: false };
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
      return { result: await saving, own: true };
    },
    forget: (key) => {
      saves.delete(key);
    },
  };
}
