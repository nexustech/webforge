/**
 * Long-running operations by the id their window gave them (#1972): an export, a publish, a page
 * being saved, a Netlify sign-in waiting for the browser. Each runs once per id, with a signal its cancel aborts,
 * and is forgotten when it ends, however it ends.
 */
export type Operations = {
  /**
   * Runs `work` as operation `id`, with its signal and a way to abort it from inside, or answers
   * `refused()` when `id` is already under way: export, publish and sign-in each answer that their
   * own way.
   */
  run<T>(
    id: string,
    refused: () => T,
    work: (signal: AbortSignal, abort: () => void) => Promise<T>,
  ): Promise<T>;
  /** Aborts operation `id`, if it's under way. */
  cancel(id: string): void;
};

/** No operations under way yet. */
export function createOperations(): Operations {
  const underWay = new Map<string, AbortController>();
  return {
    async run(id, refused, work) {
      if (underWay.has(id)) return refused();
      const controller = new AbortController();
      underWay.set(id, controller);
      try {
        return await work(controller.signal, () => controller.abort());
      } finally {
        underWay.delete(id);
      }
    },
    cancel(id) {
      underWay.get(id)?.abort();
    },
  };
}

/** The open site as an export or a publish reads it: whether it's been replaced, and its Media. */
type ReadableSite<Bytes> = {
  staleReason(): unknown;
  readMedia(hash: string): Promise<Bytes | undefined>;
};

/**
 * Reads Media for an export or a publish of `site` (#663): none once another site has replaced it,
 * and that aborts the run, as Cancel would, so nothing is written without its images. Checked
 * again once a read comes back empty: a hand-off can take the gate between the check and the read.
 */
export function readMediaOrAbort<Bytes>(
  site: ReadableSite<Bytes>,
  abort: () => void,
): (hash: string) => Promise<Bytes | undefined> {
  return async (hash) => {
    // Asked per file, not once before the export (R13b): the gate can change hands between reads.
    const blob = site.staleReason() === undefined ? await site.readMedia(hash) : undefined;
    if (blob === undefined && site.staleReason() !== undefined) abort();
    return blob;
  };
}
