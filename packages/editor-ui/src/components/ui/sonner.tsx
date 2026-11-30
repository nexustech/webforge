import { t } from "@webforge/i18n";
import type { ComponentProps } from "react";
import { Toaster as Sonner } from "sonner";
import { LoadingSpinner } from "./loading.js";

/**
 * A toast's `className` whose button is quiet, as a secondary button is: a long task's Cancel,
 * where a filled button would be the only thing that stands out (#1014).
 */
export const QUIET_ACTION_TOAST = "toast-quiet-action";

/**
 * Whether `target` is in the toasts (#1528): a modal dialog lets the focus in (the focus scope's
 * patch), and a key or a click there is the toast's, never the dialog's behind it.
 */
export function inToasts(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("[data-sonner-toaster]") !== null;
}

/**
 * Where toasts appear (Undo toasts, "Site exported"). Pass the editor theme; Sonner styles the
 * toasts from the theme tokens. Show a toast with `toast()` from this package.
 */
export function Toaster({ theme = "dark", ...props }: ComponentProps<typeof Sonner>) {
  return (
    <Sonner
      theme={theme}
      position="bottom-center"
      className="toaster group"
      // Every progress notice draws the editor's one spinner (#1745), not Sonner's own.
      icons={{ loading: <LoadingSpinner /> }}
      toastOptions={{
        // A toast that waits to be closed has a close button (#1512): named in the app's words.
        closeButtonAriaLabel: t("ui.close"),
        classNames: {
          // Clickable with a modal dialog open too, which turns the page's pointer events off (#1528).
          toast:
            "pointer-events-auto! rounded-md! border-border-strong! bg-popover! text-popover-foreground! text-sm!",
          description: "text-muted-foreground!",
          // In a toast marked QUIET_ACTION_TOAST, the secondary colours: by a more specific rule,
          // not by which comes later in the stylesheet.
          actionButton:
            "bg-primary! text-primary-foreground! [.toast-quiet-action_&]:bg-secondary! [.toast-quiet-action_&]:text-secondary-foreground!",
          cancelButton: "bg-secondary! text-secondary-foreground!",
        },
      }}
      {...props}
    />
  );
}

export { toast } from "sonner";
