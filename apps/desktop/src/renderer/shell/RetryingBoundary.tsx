import { ErrorBoundary, ErrorFallback } from "@webforge/editor-ui";
import { createContext, type ReactNode, useContext, useLayoutEffect, useState } from "react";
import type { EditorSession } from "../editor/editor-session.js";
import { createErrorRetry, type ErrorRetry } from "../editor/error-retry.js";

/**
 * The open site a window's boundaries follow while their message shows (#2870). Without one, as in
 * a story, a message goes only by its button.
 */
export const RetrySessionContext = createContext<Pick<EditorSession, "history" | "ui"> | undefined>(
  undefined,
);

/**
 * Keeps an error inside a panel or the canvas (R3): `message` and its button show in its place. It's
 * tried again by itself when what's wrong may have been mended (#2841, #2870), as `retry` says, or
 * without one as a panel is, by the window's {@link RetrySessionContext}. In a toolbar's place, the
 * message is one `line`.
 */
export function RetryingBoundary({
  message,
  actionLabel,
  retry: given,
  line = false,
  children,
}: {
  readonly message: string;
  readonly actionLabel: string;
  readonly retry?: ErrorRetry | undefined;
  readonly line?: boolean;
  readonly children: ReactNode;
}) {
  const session = useContext(RetrySessionContext);
  const [retry] = useState(
    () => given ?? (session === undefined ? undefined : createErrorRetry(session, "panel")),
  );
  return (
    <ErrorBoundary
      fallback={(reset) => (
        <RetryingError
          message={message}
          actionLabel={actionLabel}
          reset={reset}
          retry={retry}
          line={line}
        />
      )}
    >
      {children}
    </ErrorBoundary>
  );
}

function RetryingError({
  message,
  actionLabel,
  reset,
  retry,
  line,
}: {
  readonly message: string;
  readonly actionLabel: string;
  readonly reset: () => void;
  readonly retry: ErrorRetry | undefined;
  readonly line: boolean;
}) {
  // Before anything can change: a change missed here would leave the message up.
  useLayoutEffect(() => retry?.follow(reset), [retry, reset]);
  return (
    <ErrorFallback
      line={line}
      message={message}
      actionLabel={actionLabel}
      onAction={() => {
        retry?.pressed();
        reset();
      }}
    />
  );
}
