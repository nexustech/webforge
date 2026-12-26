import { createRecentlyUsed } from "@webforge/model/recently-used";
import type { RootOptions } from "react-dom/client";
import {
  type ErrorDetails,
  errorDetailsOf,
  type RendererErrorKind,
} from "../shared/error-details.js";

/** Reports an error the renderer met (R3): see {@link createErrorReporter}. */
export type ReportError = (kind: RendererErrorKind, error: unknown) => void;

/** How many different errors met while drawing a reporter remembers: as many as main keeps. */
const REMEMBERED = 20;

/**
 * Sends the name and stack frames of each error, never its message, to the main process, which
 * writes a local crash report (`window.webforge.app.reportError`). Nothing is sent anywhere else,
 * and a report that fails is dropped: reporting must never cause another error.
 *
 * An error met while drawing isn't sent again while it's among the last {@link REMEMBERED} different
 * ones, however often it comes back. The window and the canvas each have a reporter of their own: a panel or the canvas that
 * fails is tried again by itself (#2841, #2870), and main keeps only the newest reports, so its
 * repeats would push out every other. What's lost is how often it failed. The others are all sent.
 */
export function createErrorReporter(
  send: (kind: RendererErrorKind, error: ErrorDetails) => Promise<unknown>,
): ReportError {
  /** The errors met while drawing sent so far; those that keep coming back are kept. */
  const drawn = createRecentlyUsed<true>(REMEMBERED, () => 1);
  return (kind, error) => {
    const details = errorDetailsOf(error);
    if (kind === "render-error") {
      const key = JSON.stringify(details);
      if (drawn.get(key) === true) return;
      drawn.set(key, true);
    }
    // silent: this is the reporter, and a report that fails must never cause another error.
    send(kind, details).catch(() => undefined);
  };
}

/**
 * Reports what no code caught in `target` (the window): errors thrown by event handlers and
 * timers, and rejected promises nobody handled. Returns a function that stops.
 */
export function installErrorReporting(
  target: Pick<Window, "addEventListener" | "removeEventListener">,
  report: ReportError,
): () => void {
  const onError = (event: ErrorEvent) => report("uncaught-error", event.error);
  const onRejection = (event: PromiseRejectionEvent) => report("unhandled-rejection", event.reason);
  target.addEventListener("error", onError);
  target.addEventListener("unhandledrejection", onRejection);
  return () => {
    target.removeEventListener("error", onError);
    target.removeEventListener("unhandledrejection", onRejection);
  };
}

/**
 * A React root's error options: errors an error boundary caught (a panel or the canvas shows its
 * fallback) and errors none did. `log` also shows each one while developing.
 */
export function rootErrorOptions(
  report: ReportError,
  log?: (error: unknown) => void,
): Pick<RootOptions, "onCaughtError" | "onUncaughtError"> {
  return {
    onCaughtError: (error) => {
      log?.(error);
      report("render-error", error);
    },
    onUncaughtError: (error) => {
      log?.(error);
      report("uncaught-error", error);
    },
  };
}
