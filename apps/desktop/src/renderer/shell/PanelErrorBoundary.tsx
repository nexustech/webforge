import { ErrorBoundary } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { type ReactNode, useContext, useState } from "react";
import { PanelRetryContext, RetryingError } from "./RetryingError.js";

/**
 * Keeps an error inside one panel (R3): the panel shows what happened in its tab, with *Reload
 * panel*, and the rest of the editor keeps working. The window's React root reports the error. It
 * shows the panel again by itself once another element is chosen, say (#2870).
 */
export function PanelErrorBoundary({ children }: { readonly children: ReactNode }) {
  const makeRetry = useContext(PanelRetryContext);
  const [retry] = useState(() => makeRetry?.());
  return (
    <ErrorBoundary
      fallback={(reset) => (
        <RetryingError
          message={t("panels.error.message")}
          actionLabel={t("panels.error.reload")}
          reset={reset}
          retry={retry}
        />
      )}
    >
      {children}
    </ErrorBoundary>
  );
}
