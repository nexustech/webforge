import { type MouseEvent, type ReactNode, useState } from "react";
import { cn } from "../../lib/cn.js";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./alert-dialog.js";
import { Checkbox } from "./checkbox.js";

/** A {@link ConfirmDialog}'s props. Every word on it is the caller's: it holds no strings. */
export type ConfirmDialogProps = {
  readonly open: boolean;
  /** The question: "Delete Page “About”?". */
  readonly title: string;
  /**
   * What happens if the person confirms, and whether Undo brings it back. Text, or paragraphs
   * (`<p>`s). It wraps anywhere, as names and web addresses can be longer than the dialog is wide.
   * A line break in text shows only in a `long` one, so a name holding one stays in its sentence.
   */
  readonly description: ReactNode;
  /** The action, named in words: "Delete Page", never "OK". */
  readonly confirm: string;
  /** The way out: "Cancel". */
  readonly cancel: string;
  /**
   * Red, for what Undo can't bring back (T6, #1445). A change Undo reverses is the ordinary button
   * (UI rules §2, "A change Undo reverses is applied, with a notice that offers Undo").
   */
  readonly destructive?: boolean;
  /** Confirmed. The caller closes the dialog (sets `open` false); nothing else is called. */
  readonly onConfirm: () => void;
  /** Cancel or Esc. The caller closes the dialog; nothing else is called. */
  readonly onCancel: () => void;
  /** Shown under the description: pictures of what would change (an AI app's new logo). */
  readonly children?: ReactNode;
  /**
   * A second answer, quieter than the action and before Cancel: an AI app's "Always allow" (5.35).
   * Chosen, `onSelect` is called and the caller closes the dialog.
   */
  readonly alternative?: { readonly label: string; readonly onSelect: () => void } | undefined;
  /**
   * The description can be longer than the window (an AI app's plan): it scrolls, with the title
   * and the buttons kept in view (S30), and takes the focus so the keyboard can scroll it (axe).
   * Its text keeps the line breaks it's given, which set a plan's paragraphs apart.
   */
  readonly long?: boolean;
  /**
   * A tick under the description, so the person can stop questions like this one (#2543): "Don't
   * ask me again". Unticked each time the dialog opens. `onConfirmed` is called only when the
   * action is chosen with it ticked, just before `onConfirm`; Cancel and Esc leave it unasked.
   */
  readonly dontAskAgain?: { readonly label: string; readonly onConfirmed: () => void } | undefined;
};

type AnswersProps = Pick<
  ConfirmDialogProps,
  "confirm" | "cancel" | "destructive" | "onConfirm" | "alternative" | "dontAskAgain"
>;

/**
 * The dialog's tick, if it has one, and its buttons. Its own component inside the dialog's content,
 * which closes with the dialog, and keyed on the question's title, so the tick starts unticked each
 * time it opens and for each question.
 */
function Answers({
  confirm,
  cancel,
  destructive,
  onConfirm,
  alternative,
  dontAskAgain,
}: AnswersProps) {
  const [ticked, setTicked] = useState(false);
  // An answer is the caller's to close on: the action and the other answer don't close the dialog
  // themselves, so `onCancel` never follows them.
  const answered = (answer: () => void) => (event: MouseEvent) => {
    event.preventDefault();
    answer();
  };
  return (
    <>
      {dontAskAgain === undefined ? null : (
        <Checkbox
          label={dontAskAgain.label}
          checked={ticked}
          onChange={(event) => setTicked(event.currentTarget.checked)}
        />
      )}
      {/* The other answer, then Cancel, then the action (#1444); Cancel has the focus. */}
      <AlertDialogFooter>
        {alternative === undefined ? null : (
          <AlertDialogAction variant="outline" onClick={answered(alternative.onSelect)}>
            {alternative.label}
          </AlertDialogAction>
        )}
        <AlertDialogCancel>{cancel}</AlertDialogCancel>
        <AlertDialogAction
          variant={destructive === true ? "destructive" : "default"}
          onClick={answered(() => {
            if (ticked) dontAskAgain?.onConfirmed();
            onConfirm();
          })}
        >
          {confirm}
        </AlertDialogAction>
      </AlertDialogFooter>
    </>
  );
}

/**
 * Asks before an action, with Cancel and the action named in words: the editor's one
 * confirmation. Cancel has the focus first, so Enter never confirms by accident; Esc is Cancel,
 * and a click outside does nothing. The focus goes back to what opened it ({@link
 * AlertDialogContent}).
 *
 * Ask only where UI rules §2 says: a change Undo reverses is applied with a notice that offers
 * Undo, and asks first only where D7 asks, for a change that reaches past the page being edited.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirm,
  cancel,
  destructive = false,
  onConfirm,
  onCancel,
  children,
  alternative,
  long = false,
  dontAskAgain,
}: ConfirmDialogProps) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <AlertDialogContent className={long ? "flex flex-col" : undefined}>
        <AlertDialogHeader className={long ? "min-h-0" : undefined}>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div
              // A region that scrolls takes the focus, so the keyboard can scroll it (axe).
              tabIndex={long ? 0 : undefined}
              className={cn(
                "flex flex-col gap-1 [overflow-wrap:anywhere]",
                long && "min-h-0 overflow-y-auto whitespace-pre-line",
              )}
            >
              {description}
            </div>
          </AlertDialogDescription>
          {children}
        </AlertDialogHeader>
        <Answers
          // A new question replacing an open one starts unticked too.
          key={title}
          confirm={confirm}
          cancel={cancel}
          destructive={destructive}
          onConfirm={onConfirm}
          alternative={alternative}
          dontAskAgain={dontAskAgain}
        />
      </AlertDialogContent>
    </AlertDialog>
  );
}
