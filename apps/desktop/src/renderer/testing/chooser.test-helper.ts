import { vi } from "vitest";
import type { ChooseProgress, MediaApi } from "../../shared/ipc/media.js";
import type { MediaImportResult } from "../../shared/ipc-contract.js";

/** Media's dialog as a test plays it (#2748). */
export type ChooserForTest = {
  /** The calls a field or the Media panel are given. */
  readonly media: Pick<MediaApi, "choose" | "cancelChoose" | "onChooseProgress"> & {
    readonly choose: ReturnType<typeof vi.fn<MediaApi["choose"]>>;
    readonly cancelChoose: ReturnType<typeof vi.fn<MediaApi["cancelChoose"]>>;
  };
  /** Tells the latest `choose` how far its files have come, as main does. */
  tell(progress: ChooseProgress): void;
  /** Answers the latest `choose` that is held. */
  finish(result: MediaImportResult): void;
};

/**
 * Media's dialog for tests: each `choose` answers `answer` at once, or, without one, is held until
 * {@link ChooserForTest.finish}, its files chosen and coming in, so a test can act meanwhile.
 */
export function chooserForTest(answer?: MediaImportResult): ChooserForTest {
  const listeners = new Set<(operationId: string, progress: ChooseProgress) => void>();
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
    cancelChoose: vi.fn<MediaApi["cancelChoose"]>(async () => null),
    onChooseProgress: (listener: (operationId: string, progress: ChooseProgress) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return {
    media,
    tell(progress) {
      for (const listener of listeners) listener(latest, progress);
    },
    finish(result) {
      held?.(result);
      held = undefined;
    },
  };
}
