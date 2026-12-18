import {
  Dialog,
  DialogContent,
  DialogTitle,
  ErrorBoundary,
  ErrorFallback,
} from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { type ReactNode, useState } from "react";

/**
 * Keeps an error inside one window dialog (#1320), as a panel's is kept in the panel (R3): the
 * dialog's place shows what happened, and the editor behind it keeps working. Closing it, with its
 * button or Escape, closes the dialog through `close`, so it's drawn anew when it's next opened.
 * The window's React root reports the error, as it does any an error boundary catches.
 *
 * With `giveUp`, once its message has been closed, any further error draws nothing until this is
 * mounted again (the editor opened again: the site reopened, or the window reloaded), and the root
 * still reports each one (#2007). It's for what draws while closed, as an editor overlay does, whose
 * message would otherwise come straight back, the editor behind it out of reach; an effect that
 * fails runs again as it's drawn again. A given-up overlay with an open state (F2's rename, a
 * shared section's name) then does nothing when next opened. That's accepted: it has already
 * failed once, and the root reported each error. Without `giveUp`, as for the window's dialogs,
 * its message shows for each error.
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
  // Its message closed once: with `giveUp`, a further error draws nothing.
  const [gaveUp, setGaveUp] = useState(false);
  return (
    <ErrorBoundary
      fallback={(reset) => {
        if (gaveUp) return null;
        const closed = () => {
          close();
          if (giveUp) setGaveUp(true);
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
    </ErrorBoundary>
  );
}
