import { t } from "@webforge/i18n";
import type { ReactNode } from "react";
import { RetryingBoundary } from "./RetryingBoundary.js";

/**
 * Keeps an error inside one panel (R3): the panel shows what happened in its tab, with *Reload
 * panel*, and the rest of the editor keeps working. The window's React root reports the error. It
 * shows the panel again by itself once another element is chosen, say (#2870).
 */
export function PanelErrorBoundary({ children }: { readonly children: ReactNode }) {
  return (
    <RetryingBoundary message={t("panels.error.message")} actionLabel={t("panels.error.reload")}>
      {children}
    </RetryingBoundary>
  );
}
