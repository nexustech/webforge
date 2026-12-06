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
 * waits in the store for the next test's Toaster. A test that showed none doesn't wait, nor one
 * given `wait: false`: no Toaster drew its toasts, so no timer was started, or its timers are fake,
 * which never fire on their own.
 */
export async function settleToasts(
  before: ToastsBefore,
  { wait = true }: { readonly wait?: boolean } = {},
): Promise<void> {
  if (toast.getHistory() === before.history) return;
  if (wait) await new Promise((resolve) => setTimeout(resolve, TOAST_REMOVAL_MS + 50));
  toast.dismiss();
}

/** A Sonner toast, as a Toaster draws one. */
const DRAWN_TOAST = "[data-sonner-toast]";

/**
 * Whether a Toaster draws a toast from now on, while the test runs (#1487): only a drawn one can be
 * closed onto Sonner's removal timer. Most tests show toasts no Toaster draws (an area's notice
 * with none on screen), and those needn't wait. None in a test without a document (main's).
 */
export function watchDrawnToasts(): () => boolean {
  if (typeof document === "undefined" || typeof MutationObserver === "undefined")
    return () => false;
  let drawn = document.querySelector(DRAWN_TOAST) !== null;
  const added = (records: readonly MutationRecord[]) =>
    records.some((record) =>
      [...record.addedNodes].some(
        (node) =>
          node instanceof Element && (node.matches(DRAWN_TOAST) || node.querySelector(DRAWN_TOAST)),
      ),
    );
  const observer = new MutationObserver((records) => {
    drawn ||= added(records);
  });
  observer.observe(document, { childList: true, subtree: true });
  return () => {
    drawn ||= added(observer.takeRecords());
    observer.disconnect();
    return drawn;
  };
}

/**
 * {@link settleToasts} after every test of the project whose setup file calls it (#1487): editor-ui's
 * and the desktop renderer's, the projects whose tests show toasts. Registered by a setup file, so it
 * runs after each test file's own `afterEach(cleanup)` (Vitest runs the last registered first),
 * while the test's window is still there. It waits only after a test in which a Toaster drew a
 * toast, with real timers.
 */
export function settleToastsAfterEachTest(): void {
  let before: ToastsBefore | undefined;
  let drawn: () => boolean = () => false;
  beforeEach(() => {
    before = toastsBefore();
    drawn = watchDrawnToasts();
  });
  afterEach(async () => {
    const wait = drawn() && !vi.isFakeTimers();
    if (before !== undefined) await settleToasts(before, { wait });
  });
}

// Simple mode in tests (#1738): what it never shows, and a render at either level.
export { atLevel, SIMPLE_MODE_CODES, simpleModeCodes } from "./simple-mode.js";
