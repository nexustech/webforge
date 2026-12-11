import {
  Dialog,
  DialogContent,
  DialogTitle,
  ErrorBoundary,
  ErrorFallback,
} from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { type ReactNode, useEffect, useState } from "react";

/**
 * Keeps an error inside one window dialog (#1320), as a panel's is kept in the panel (R3): the
 * dialog's place shows what happened, and the editor behind it keeps working. Closing it, with its
 * button or Escape, closes the dialog through `close`, so it's drawn anew when it's next opened.
 * The window's React root reports the error, as it does any an error boundary catches.
 *
 * With `giveUp`, an error again as soon as its message is closed, before it has drawn once, draws
 * nothing until this is drawn anew (#2007): for what draws while closed, as an editor overlay does,
 * whose message would otherwise come straight back, the editor behind it out of reach.
 */
export function DialogErrorBoundary({
  children,
  close,
  giveUp = false,
}: {
  readonly children: ReactNode;
  /** Closes the dialog in its area's state, so it's drawn anew when it next opens. */
  readonly close: () => void;
  readonly giveUp?: boolean;
}) {
  // Its message closed, and not drawn since: a second error then is the same one.
  const [retrying, setRetrying] = useState(false);
  return (
    <ErrorBoundary
      fallback={(reset) => {
        if (giveUp && retrying) return null;
        const closed = () => {
          close();
          setRetrying(true);
          reset();
        };
        return (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open) closed();
            }}
          >
            <DialogContent
              aria-describedby={undefined}
              showClose={false}
              // `sm:`, as the primitive's own width is, so this one wins from 640 px (#1455).
              className="h-auto min-h-48 sm:max-w-sm"
            >
              <DialogTitle className="sr-only">{t("panels.dialogError.title")}</DialogTitle>
              <ErrorFallback
                message={t("panels.dialogError.message")}
                actionLabel={t("panels.dialogError.close")}
                onAction={closed}
              />
            </DialogContent>
          </Dialog>
        );
      }}
    >
      {children}
      <Drawn onDrawn={() => setRetrying(false)} />
    </ErrorBoundary>
  );
}

/** Calls `onDrawn` each time what's beside it is drawn without an error. */
function Drawn({ onDrawn }: { readonly onDrawn: () => void }) {
  useEffect(() => {
    onDrawn();
  });
  return null;
}
