/** What came of a key's save: its result, and whether the caller's own save gave it. */
export type SaveOnceResult<T> = { readonly result: T; readonly own: boolean };

/** A save made once per key: see {@link createSaveOnce}. */
export type SaveOnce<T> = {
  /**
   * `save` for `key`, unless a save for it is under way or has worked: then that one's result,
   * waited for. `save` never rejects: a failure is a result `failed` says is one.
   */
  run(key: string, save: () => Promise<T>): Promise<SaveOnceResult<T>>;
  /** Forgets `key`'s save, under way or done: the next `run` for it saves anew. */
  forget(key: string): void;
};

/**
 * A save made once per key, as the version saved before an assistant's or an AI app's first change
 * is (S20): the callers asking at once all wait for the one save.
 *
 * - **A failed save is forgotten** by whoever finds it failed, so the next caller saves again:
 *   the one whose save it was, and each that waited on it, which then saves again itself or waits
 *   on the save another of them has started (#2557).
 * - **Only while it is still the key's.** A save that `forget` let go of while it ran, and that
 *   then fails, leaves the save that has taken its place.
 *
 * Each caller saves at most once, so a caller waiting on failures ends: each failure it finds is
 * a save of another caller's, which has returned.
 */
export function createSaveOnce<T>(failed: (result: T) => boolean): SaveOnce<T> {
  const saves = new Map<string, Promise<T>>();
  const forgetFailed = (key: string, save: Promise<T>) => {
    if (saves.get(key) === save) saves.delete(key);
  };
  return {
    run: async (key, save) => {
      for (let pending = saves.get(key); pending !== undefined; pending = saves.get(key)) {
        const result = await pending;
        if (!failed(result)) return { result, own: false };
        forgetFailed(key, pending);
      }
      const saving = save();
      saves.set(key, saving);
      const result = await saving;
      if (failed(result)) forgetFailed(key, saving);
      return { result, own: true };
    },
    forget: (key) => {
      saves.delete(key);
    },
  };
}
