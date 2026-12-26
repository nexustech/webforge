import { ErrorBoundary } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import type { ComponentType, ReactNode } from "react";
import type { ErrorRetry } from "../editor/error-retry.js";
import { RetryingError } from "./RetryingError.js";

/**
 * Keeps an error inside the canvas (R3): it shows what happened, with *Reload page*, and the panels
 * keep working. Both the canvas's own React root and the window's report the error. With `retry`, it
 * shows the page again by itself once what's wrong is undone, say (#2841).
 */
export function CanvasErrorBoundary({
  retry,
  children,
}: {
  readonly retry?: ErrorRetry;
  readonly children: ReactNode;
}) {
  return (
    <ErrorBoundary
      fallback={(reset) => (
        <RetryingError
          message={t("canvas.error.message")}
          actionLabel={t("canvas.error.reload")}
          reset={reset}
          retry={retry}
        />
      )}
    >
      {children}
    </ErrorBoundary>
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
