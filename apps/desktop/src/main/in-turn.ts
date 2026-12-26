/** What gives up a job still waiting its turn, and what it then answers. */
export type GiveUp<R> = { readonly signal: AbortSignal; readonly answer: () => R };

/** Runs a job after every job asked before it: see {@link createTurns}. */
export type Turns = <R>(job: () => Promise<R>, giveUp?: GiveUp<R>) => Promise<R>;

/**
 * Jobs that take turns: each runs after every job asked before it, whether they worked or not,
 * and gives its own result or failure, which the turns don't hold on to. A JSON store's reads and writes take turns so a write never
 * lands on another's half (`json-store.ts`), and so do a font library's manifest writes; the assistant's keys keep a key and change the
 * provider in turn, so a key is never kept for an address that has changed (#2702).
 *
 * - **A job never waits on its own turns.** A job that awaits a call taking the same turns waits
 *   for itself, for ever. Nothing guards against it: each user keeps its jobs from doing so, and
 *   says how where it takes them.
 * - **Each set of turns is its own.** A job may wait on another set (a keys' job reads the settings
 *   through the settings store's turns) only while that set never waits on this one: the store's
 *   jobs touch nothing but its file.
 * - **A job given up on before its turn answers at once,** and never runs (`giveUp`, #2850). Once
 *   it runs, stopping it is its own to do.
 */
export function createTurns(): Turns {
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <R>(job: () => Promise<R>): Promise<R> => {
    const result = queue.then(job, job);
    queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };
  return <R>(job: () => Promise<R>, giveUp?: GiveUp<R>): Promise<R> => {
    if (giveUp === undefined) return inTurn(job);
    const { signal, answer } = giveUp;
    if (signal.aborted) return Promise.resolve(answer());
    return new Promise((resolve, reject) => {
      let waiting = true;
      const stop = () => {
        waiting = false;
        resolve(answer());
      };
      signal.addEventListener("abort", stop, { once: true });
      void inTurn(async () => {
        if (!waiting) return;
        signal.removeEventListener("abort", stop);
        await job().then(resolve, reject);
      });
    });
  };
}
