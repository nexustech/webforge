import type { MediaProgress } from "../shared/ipc/media.js";
import { createOperations } from "./operations.js";

/**
 * The imports under way, by operation (A14): files chosen (#2748), dropped or pasted (#2861).
 * Media's Cancel stops any of them, so they are kept together.
 */
export type ImportsUnderWay = {
  /** Runs `work` as import `id`, or answers `refused()` when there's one of that id already. */
  run<T>(
    id: string,
    refused: () => T,
    work: (options: {
      readonly signal: AbortSignal;
      readonly onProgress: (done: number, total: number) => void;
    }) => Promise<T>,
  ): Promise<T>;
  cancel(id: string): void;
};

/** No imports under way yet; `sendProgress` tells the editor's window how far one has come. */
export function createImports(
  sendProgress: (operationId: string, progress: MediaProgress) => void,
): ImportsUnderWay {
  const operations = createOperations();
  return {
    run: (id, refused, work) =>
      operations.run(id, refused, (signal) =>
        // Told from 0 at once, so the window can show the files being added, and stop them.
        work({ signal, onProgress: (done, total) => sendProgress(id, { done, total }) }),
      ),
    cancel: operations.cancel,
  };
}
