import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@webforge/editor-ui";
import type { ReactNode } from "react";

// A dialog and a question with the editor's real parts, for tests of what reaches the page behind
// them (#3253, #3262).

/** A dialog with a field, "Name", and a button, "Cancel", then `children`. */
export function DialogForTest({
  title = "Settings",
  open = true,
  editsSite = false,
  children,
}: {
  readonly title?: string;
  readonly open?: boolean;
  readonly editsSite?: boolean;
  readonly children?: ReactNode;
}) {
  return (
    <Dialog open={open}>
      <DialogContent editsSite={editsSite}>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>A dialog.</DialogDescription>
        <input aria-label="Name" />
        <button type="button">Cancel</button>
        {children}
      </DialogContent>
    </Dialog>
  );
}

/** A question with one answer, "Keep Editing". */
export function QuestionForTest({ open = true }: { readonly open?: boolean }) {
  return (
    <AlertDialog open={open}>
      <AlertDialogContent>
        <AlertDialogTitle>Discard your changes?</AlertDialogTitle>
        <AlertDialogDescription>They’ll be lost.</AlertDialogDescription>
        <AlertDialogCancel>Keep Editing</AlertDialogCancel>
      </AlertDialogContent>
    </AlertDialog>
  );
}
