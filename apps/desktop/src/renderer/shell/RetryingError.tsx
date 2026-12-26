import { ErrorFallback } from "@webforge/editor-ui";
import { createContext, useLayoutEffect } from "react";
import type { ErrorRetry } from "../editor/error-retry.js";

/**
 * Makes each panel its {@link ErrorRetry} (#2870): the window's, by the open site's changes. None
 * without one, as in a story: a panel's message then goes only by its button.
 */
export const PanelRetryContext = createContext<(() => ErrorRetry) | undefined>(undefined);

/**
 * A panel's or the canvas's message after an error (R3), which tries again by itself when `retry`
 * says what's wrong may have been mended (#2841), as well as from its button. `reset` tries again.
 */
export function RetryingError({
  message,
  actionLabel,
  reset,
  retry,
}: {
  readonly message: string;
  readonly actionLabel: string;
  readonly reset: () => void;
  readonly retry: ErrorRetry | undefined;
}) {
  // Before anything can change: a change missed here would leave the message up.
  useLayoutEffect(() => retry?.follow(reset), [retry, reset]);
  // Each time it's drawn. A panel fails in the same drawing as the try, so its message never goes.
  useLayoutEffect(() => retry?.shown());
  return (
    <ErrorFallback
      message={message}
      actionLabel={actionLabel}
      onAction={() => {
        retry?.pressed();
        reset();
      }}
    />
  );
}
