import { t } from "@webforge/i18n";
import type { ComponentType, ReactNode } from "react";
import type { ErrorRetry } from "../editor/error-retry.js";
import { RetryingBoundary } from "./RetryingBoundary.js";

/**
 * Keeps an error inside the canvas (R3): it shows what happened, with *Reload page*, and the panels
 * keep working. Both the canvas's own React root and the window's report the error. It
 * shows the page again by itself once what's wrong is undone, say (#2841): the engine's as its
 * `retry` says, and the window's, round the canvas and its toolbars, as a panel is.
 */
export function CanvasErrorBoundary({
  retry,
  children,
}: {
  readonly retry?: ErrorRetry;
  readonly children: ReactNode;
}) {
  return (
    <RetryingBoundary
      message={t("canvas.error.message")}
      actionLabel={t("canvas.error.reload")}
      retry={retry}
    >
      {children}
    </RetryingBoundary>
  );
}

/** {@link CanvasErrorBoundary} with `retry`, for the engine, which draws it in its own React root. */
export function canvasErrorBoundary(
  retry: ErrorRetry,
): ComponentType<{ readonly children: ReactNode }> {
  return function RetryingCanvasErrorBoundary({ children }) {
    return <CanvasErrorBoundary retry={retry}>{children}</CanvasErrorBoundary>;
  };
}
