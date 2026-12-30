import { AsyncLocalStorage } from "node:async_hooks";

/** Runs one switch of site at a time (#1778): see {@link createOpenQueue}. */
export type OpenQueue = {
  /**
   * Runs `task` once no other switch runs, and gives its result. While it waits, a later request
   * takes its place: it's dropped, and gives `superseded()` instead, never an error.
   */
  run<T>(task: () => Promise<T>, superseded: () => T): Promise<T>;
  /**
   * Drops the switch that waits, if one does, as superseded: the person chose to stay with the open
   * site (#3018), so it mustn't ask them the same again at once.
   */
  dropWaiting(): void;
};

/**
 * One switch of site at a time in main (#1778): opening, making, opening from a ZIP or as a new
 * site, closing, and a site handed over by the system (`hand-off.ts`). Each runs from saving the
 * open site to the session's change; the file dialogs before it stay outside, so a hand-off never
 * waits behind a dialog the person has open.
 *
 * - **The last site asked for wins.** A switch that runs finishes. Requests that arrive meanwhile
 *   collapse to the latest: each earlier one is dropped as superseded, as two quick double-clicks
 *   end with the second site open.
 * - **A switch that fails or throws frees the queue** for the next, and its caller gets its error.
 * - **A switch never asks for another and waits for it,** which would wait forever: a task that
 *   calls `run` is refused with an error at once.
 */
export function createOpenQueue(): OpenQueue {
  const inside = new AsyncLocalStorage<true>();
  let running = false;
  let waiting: { readonly start: () => void; readonly drop: () => void } | undefined;
  const next = () => {
    const after = waiting;
    waiting = undefined;
    running = after !== undefined;
    after?.start();
  };
  return {
    run<T>(task: () => Promise<T>, superseded: () => T): Promise<T> {
      if (inside.getStore() === true) {
        return Promise.reject(new Error("A switch of site asked for another while it ran"));
      }
      return new Promise<T>((resolve, reject) => {
        const start = () => {
          // In the task's own context, so a call from inside it is known; a throw rejects.
          const result = (async () => inside.run(true, task))();
          result.then(resolve, reject).finally(next);
        };
        if (!running) {
          running = true;
          start();
          return;
        }
        waiting?.drop();
        waiting = { start, drop: () => resolve(superseded()) };
      });
    },
    dropWaiting() {
      waiting?.drop();
      waiting = undefined;
    },
  };
}
