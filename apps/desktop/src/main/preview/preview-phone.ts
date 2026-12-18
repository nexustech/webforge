import type { PreviewDeps } from "./preview-deps.js";
import type { PreviewServer } from "./preview-server.js";

/** How often the phone's address is checked for, while a phone can open the preview. */
export const ADDRESS_CHECK_MS = 5_000;

/**
 * While a phone can open the preview: the check that its address is still this computer's (S9).
 * Once it isn't, the window is told and the phone's listener stops.
 */
export type AddressWatch = {
  /**
   * Checks for `host`, in place of any check before, and stops `server`'s phone listener once
   * it's gone.
   */
  watch(host: string, server: Pick<PreviewServer, "stop"> | undefined): void;
  /** Checks no more: the phone's listener stopped, or the preview did. */
  stop(): void;
};

/** No check yet. */
export function createAddressWatch(
  deps: Pick<PreviewDeps, "hasAddress" | "phoneStopped">,
): AddressWatch {
  let checking: ReturnType<typeof setInterval> | undefined;
  const stop = () => {
    clearInterval(checking);
    checking = undefined;
  };
  return {
    watch(host, server) {
      stop();
      checking = setInterval(() => {
        if (deps.hasAddress(host)) return;
        // The window is told before the listener closes, as for the idle stop.
        stop();
        deps.phoneStopped();
        void server?.stop("network");
      }, ADDRESS_CHECK_MS);
    },
    stop,
  };
}
