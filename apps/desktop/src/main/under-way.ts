/** Work of more than one step that has started and not ended: see {@link createUnderWay}. */
export type UnderWay = {
  /** Counts `work` as under way until it settles, and answers what it answers. */
  track<T>(work: Promise<T>): Promise<T>;
  /**
   * Resolves once nothing is under way, what starts meanwhile included: at once if nothing is.
   * Never rejects, as each piece of work's failure is its caller's.
   */
  idle(): Promise<void>;
};

/** Keeps hold of work under way, for whoever must wait for the whole of it (#2999). */
export function createUnderWay(): UnderWay {
  const works = new Set<Promise<unknown>>();
  return {
    track(work) {
      const ended = work
        .then(
          () => undefined,
          () => undefined,
        )
        .then(() => void works.delete(ended));
      works.add(ended);
      return work;
    },
    async idle() {
      while (works.size > 0) await Promise.all(works);
    },
  };
}
