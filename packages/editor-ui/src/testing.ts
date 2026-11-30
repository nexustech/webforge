// Helpers for tests, at @webforge/editor-ui/testing: the app never imports this entry, so its bundle
// doesn't carry them (nor Vitest). They import Sonner itself, the one instance the Toaster uses: its
// toasts are a module's store.
import { toast } from "sonner";
import { afterEach, beforeEach, vi } from "vitest";

/**
 * How long a closed toast stays before Sonner removes it, in ms: `TIME_BEFORE_UNMOUNT` in sonner
 * 2.0.8, which it doesn't export. The settle waits a little longer.
 */
export const TOAST_REMOVAL_MS = 200;

/** What a test is compared with: Sonner's history now. */
export type ToastsBefore = { readonly history: unknown };

/**
 * Sonner's toasts before a test (#1487). Its history is a new array whenever a toast is shown or
 * changed, and only then, so the same array after the test means it showed none: whatever the
 * count, which Sonner keeps to its last 100.
 */
export function toastsBefore(): ToastsBefore {
  return { history: toast.getHistory() };
}

/**
 * After a test, once its own cleanup has unmounted what it drew (#1477, #1487): when it showed a
 * toast, waits out Sonner's removal of a closed one, on a timer unmounting doesn't cancel and that
 * would otherwise fire after the test's window is gone; then dismisses what's left, so no toast
 * waits in the store for the next test's Toaster. A test that showed none, or whose timers are fake
 * (`wait: false`, as a fake timer never fires on its own), doesn't wait.
 */
export async function settleToasts(
  before: ToastsBefore,
  { wait = true }: { readonly wait?: boolean } = {},
): Promise<void> {
  if (toast.getHistory() === before.history) return;
  if (wait) await new Promise((resolve) => setTimeout(resolve, TOAST_REMOVAL_MS + 50));
  toast.dismiss();
}

/**
 * {@link settleToasts} after every test of the project whose setup file calls it (#1487): editor-ui's
 * and the desktop renderer's, the projects whose tests show toasts. Registered by a setup file, so it
 * runs after each test file's own `afterEach(cleanup)` (Vitest runs the last registered first),
 * while the test's window is still there.
 */
export function settleToastsAfterEachTest(): void {
  let before: ToastsBefore | undefined;
  beforeEach(() => {
    before = toastsBefore();
  });
  afterEach(async () => {
    if (before !== undefined) await settleToasts(before, { wait: !vi.isFakeTimers() });
  });
}
