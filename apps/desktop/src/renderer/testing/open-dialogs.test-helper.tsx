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

/** What they say, which the tests find them by. */
const WORDS = {
  field: "Name",
  button: "Cancel",
  question: "Discard your changes?",
  answer: "Keep Editing",
};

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
        <DialogDescription>{title}</DialogDescription>
        <input aria-label={WORDS.field} />
        <button type="button">{WORDS.button}</button>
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
        <AlertDialogTitle>{WORDS.question}</AlertDialogTitle>
        <AlertDialogDescription>{WORDS.question}</AlertDialogDescription>
        <AlertDialogCancel>{WORDS.answer}</AlertDialogCancel>
      </AlertDialogContent>
    </AlertDialog>
  );
}
