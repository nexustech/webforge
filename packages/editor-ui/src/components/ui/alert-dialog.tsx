import { AlertDialog as AlertDialogPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../../lib/cn.js";
import { buttonVariants } from "./button.js";
import type { ConfirmDialog } from "./confirm-dialog.js";
import { dialogStyles } from "./dialog-styles.js";
import { useReturnFocus } from "./return-focus.js";
import { inToasts } from "./sonner.js";

/**
 * The parts of a question that needs an answer before the work goes on. A confirmation, an action
 * with Cancel ("Delete Page “About”?"), is {@link ConfirmDialog}, never built from these: they
 * are for a question that is more than that, such as a choice between answers with a field of its
 * own (Theme Studio's colour in use, Code Trust).
 */
export function AlertDialog(props: ComponentProps<typeof AlertDialogPrimitive.Root>) {
  return <AlertDialogPrimitive.Root data-slot="alert-dialog" {...props} />;
}

/** The button that opens the confirmation. */
export function AlertDialogTrigger(props: ComponentProps<typeof AlertDialogPrimitive.Trigger>) {
  return <AlertDialogPrimitive.Trigger data-slot="alert-dialog-trigger" {...props} />;
}

/**
 * The confirmation panel. It has no close button: the person picks an action or presses Esc. It
 * gives the focus back to what had it when it opened ({@link useReturnFocus}).
 */
export function AlertDialogContent({
  className,
  onOpenAutoFocus,
  onCloseAutoFocus,
  onEscapeKeyDown,
  ...props
}: ComponentProps<typeof AlertDialogPrimitive.Content>) {
  const returnFocus = useReturnFocus({ onOpenAutoFocus, onCloseAutoFocus });
  return (
    <AlertDialogPrimitive.Portal>
      <AlertDialogPrimitive.Overlay
        data-slot="alert-dialog-overlay"
        className={dialogStyles.overlay}
      />
      <AlertDialogPrimitive.Content
        data-slot="alert-dialog-content"
        className={cn(dialogStyles.content, className)}
        {...props}
        {...returnFocus}
        // Escape on a notice is the notice's, not this dialog's (#1528).
        onEscapeKeyDown={(event) => {
          if (inToasts(event.target)) {
            event.preventDefault();
            return;
          }
          onEscapeKeyDown?.(event);
        }}
      />
    </AlertDialogPrimitive.Portal>
  );
}

/** Title and description at the top. */
export function AlertDialogHeader({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-dialog-header"
      className={cn(dialogStyles.header, className)}
      {...props}
    />
  );
}

/** Cancel and the action; the action goes last. */
export function AlertDialogFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-dialog-footer"
      className={cn(dialogStyles.footer, className)}
      {...props}
    />
  );
}

/** The question being asked. */
export function AlertDialogTitle({
  className,
  ...props
}: ComponentProps<typeof AlertDialogPrimitive.Title>) {
  return (
    <AlertDialogPrimitive.Title
      data-slot="alert-dialog-title"
      className={cn(dialogStyles.title, className)}
      {...props}
    />
  );
}

/** What happens if the person confirms, and whether it can be undone. */
export function AlertDialogDescription({
  className,
  ...props
}: ComponentProps<typeof AlertDialogPrimitive.Description>) {
  return (
    <AlertDialogPrimitive.Description
      data-slot="alert-dialog-description"
      className={cn(dialogStyles.description, className)}
      {...props}
    />
  );
}

/** Confirms. `variant="destructive"` for Delete. */
export function AlertDialogAction({
  className,
  variant = "default",
  ...props
}: ComponentProps<typeof AlertDialogPrimitive.Action> & {
  readonly variant?: "default" | "destructive" | "outline";
}) {
  return (
    <AlertDialogPrimitive.Action
      data-slot="alert-dialog-action"
      data-variant={variant}
      className={cn(buttonVariants({ variant }), className)}
      {...props}
    />
  );
}

/**
 * Closes without doing anything; focused first, so Enter never confirms by accident. The filled
 * grey every dialog's Cancel has (#1444).
 */
export function AlertDialogCancel({
  className,
  ...props
}: ComponentProps<typeof AlertDialogPrimitive.Cancel>) {
  return (
    <AlertDialogPrimitive.Cancel
      data-slot="alert-dialog-cancel"
      data-variant="secondary"
      data-way-out=""
      className={cn(buttonVariants({ variant: "secondary" }), className)}
      {...props}
    />
  );
}
