import { vi } from "vitest";
import type { MediaApi, MediaProgress } from "../../shared/ipc/media.js";
import type { MediaImportResult } from "../../shared/ipc-contract.js";

/** Media's dialog as a test plays it (#2748). */
export type ChooserForTest = {
  /** The calls a field or the Media panel are given. */
  readonly media: Pick<MediaApi, "choose" | "cancelImport" | "onImportProgress"> & {
    readonly choose: ReturnType<typeof vi.fn<MediaApi["choose"]>>;
    readonly cancelImport: ReturnType<typeof vi.fn<MediaApi["cancelImport"]>>;
  };
  /** Tells the latest `choose`, or `operationId`'s, how far its files have come, as main does. */
  tell(progress: MediaProgress, operationId?: string): void;
  /** Answers the latest `choose` that is held. */
  finish(result: MediaImportResult): void;
};

/**
 * Media's dialog for tests: each `choose` answers `answer` at once, or, without one, is held until
 * {@link ChooserForTest.finish}, its files chosen and coming in, so a test can act meanwhile.
 */
export function chooserForTest(answer?: MediaImportResult): ChooserForTest {
  const listeners = new Set<(operationId: string, progress: MediaProgress) => void>();
  let latest = "";
  let held: ((result: MediaImportResult) => void) | undefined;
  const media = {
    choose: vi.fn<MediaApi["choose"]>(async (_sessionId, operationId) => {
      latest = operationId;
      if (answer !== undefined) return answer;
      return new Promise<MediaImportResult>((resolve) => {
        held = resolve;
      });
    }),
    cancelImport: vi.fn<MediaApi["cancelImport"]>(async () => null),
    onImportProgress: (listener: (operationId: string, progress: MediaProgress) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return {
    media,
    tell(progress, operationId = latest) {
      for (const listener of listeners) listener(operationId, progress);
    },
    finish(result) {
      held?.(result);
      held = undefined;
    },
  };
}
