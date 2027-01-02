import { type DisabledReasonText, t } from "@webforge/i18n";
import { XIcon } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import {
  type ComponentProps,
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "../../lib/cn.js";
import { EDITS_SITE_ATTRIBUTE } from "../../lib/open-dialogs.js";
import { withKeys } from "../../lib/shortcuts.js";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./alert-dialog.js";
import { Button, type ButtonProps } from "./button.js";
import { dialogStyles } from "./dialog-styles.js";
import { useReturnFocus } from "./return-focus.js";
import { inToasts } from "./sonner.js";
import { WithTooltip } from "./tooltip.js";

export { dialogStyles };

/**
 * What a dialog asks before it throws something away, where "Discard your changes?" would be wrong:
 * what would go isn't the person's own (#3155). Its buttons are the same, _Keep Editing_ and
 * _Discard_.
 */
type DiscardQuestion = {
  readonly title: string;
  readonly description: string;
};

/** A part of a dialog with changes: what it asks with, and whether they outlast the dialog. */
type ChangedPart = {
  readonly question: DiscardQuestion | undefined;
  readonly keptOnClose: boolean;
};

/** What a part says of its changes, beside whether it has any: see {@link useUnsavedChanges}. */
type UnsavedOptions = {
  readonly question?: DiscardQuestion | undefined;
  readonly keptOnClose?: boolean | undefined;
};

/**
 * What a dialog's content tells its {@link Dialog}: whether something in it has changed (#1439).
 * Each part that reports does so under its own key, so one part with nothing changed doesn't hide
 * another's changes.
 */
type Unsaved = {
  readonly report: (key: symbol, changed: ChangedPart | undefined) => void;
  /** Whether some part has changes now, read as the dialog would close. */
  readonly changed: () => boolean;
  /** Asks "Discard your changes?" when some part has them, running `then` on Discard. */
  readonly ask: (then: () => void) => void;
  /** Why the dialog can't be left now, if it can't: see {@link Dialog}'s `held`. */
  readonly held: false | DisabledReasonText;
};

const UnsavedContext = createContext<Unsaved | null>(null);

/** Each open dialog's own answer to {@link dialogHasChanges}. */
const openDialogs = new Set<() => boolean>();

/**
 * Whether an open dialog has changes that closing the window, or opening another site, would throw
 * away (#3244): what {@link useUnsavedChanges} reports, which Esc asks about too, but for those
 * `keptOnClose`. Not a dialog that is `held`, as main is already acting on what it holds; one busy
 * with what can still be refused, and not `held`, goes on being counted.
 */
export function dialogHasChanges(): boolean {
  return [...openDialogs].some((hasChanges) => hasChanges());
}

/**
 * Says whether the dialog this is drawn in has changes that closing would throw away (#1439,
 * MVP §7 item 66). While it has, a click outside doesn't close the dialog, and Esc or its X asks
 * "Discard your changes?" first; with none, all three close it at once, as in a dialog that never
 * calls this. Its own Cancel, Save, and anything else that sets `open` itself, close it without
 * asking. For a dialog whose `open` is controlled. `question` is asked instead, unless another part
 * of the dialog has changes of the person's own.
 *
 * Closing the window, or opening another site, asks about them too ({@link dialogHasChanges}).
 * `keptOnClose` says it needn't: the changes are in the site already, and only Esc would take them
 * back (_Style This…_).
 */
export function useUnsavedChanges(
  changed: boolean,
  { question, keptOnClose = false }: UnsavedOptions = {},
): void {
  const unsaved = useContext(UnsavedContext);
  const [key] = useState(() => Symbol("unsaved"));
  // Before the browser paints, so a key pressed straight after a change already sees it.
  useLayoutEffect(() => {
    unsaved?.report(key, changed ? { question, keptOnClose } : undefined);
    return () => unsaved?.report(key, undefined);
  }, [unsaved, key, changed, question, keptOnClose]);
}

/**
 * What leaves a step of the dialog this is drawn in without closing it, such as a form's **Back**
 * (#1456), asks with: `(then) => void` runs `then` at once when nothing in the dialog has changed,
 * and otherwise asks "Discard your changes?" as Esc does, running `then` on _Discard_ and nothing
 * on _Keep Editing_. Outside a {@link Dialog}, it runs `then` at once. After _Discard_, the focus
 * doesn't go back to where the question was asked from, which `then` takes away: `then` places it.
 */
export function useAskBeforeDiscarding(): (then: () => void) => void {
  const unsaved = useContext(UnsavedContext);
  return unsaved?.ask ?? runNow;
}

const runNow = (then: () => void) => then();

/**
 * {@link useUnsavedChanges} as an element, for a dialog whose state lives above its `Dialog`:
 * drawn anywhere in its content.
 */
export function UnsavedChanges({
  changed,
  ...options
}: UnsavedOptions & { readonly changed: boolean }) {
  useUnsavedChanges(changed, options);
  return null;
}

/** What to ask for the parts `changed`: undefined, "Discard your changes?", if any gave no other. */
function questionFor(changed: ReadonlyMap<symbol, ChangedPart>) {
  const questions = [...changed.values()].map(({ question }) => question);
  return questions.includes(undefined) ? undefined : questions[0];
}

/**
 * A modal dialog (Page Settings, Site Settings). One whose content has changes
 * ({@link useUnsavedChanges}) asks before Esc or its X throws them away, as the app does before the
 * window closes ({@link dialogHasChanges}). That needs `open` and `onOpenChange` given: a dialog
 * left to open and close itself (`defaultOpen`, a `DialogTrigger`) would close anyway, its changes
 * lost.
 *
 * `held` keeps it open while main answers what it asked for (#3162), and says why: Esc, a click
 * outside, its X and its Cancel do nothing, and nothing is asked, so what it holds is still there if
 * the answer is no. Its own fields and buttons are its caller's to turn off.
 */
export function Dialog({
  held = false,
  onOpenChange,
  children,
  ...props
}: ComponentProps<typeof DialogPrimitive.Root> & {
  readonly held?: false | DisabledReasonText;
}) {
  // The parts with changes. A ref, not state: read as the dialog would close, it holds the latest
  // reports, not the last render's.
  const changed = useRef(new Map<symbol, ChangedPart>());
  // What _Discard_ does, while the question is asked: close the dialog, or leave a step of it.
  const [asking, setAsking] = useState<
    { readonly kind: "close" } | { readonly kind: "step"; readonly onDiscard: () => void }
  >();
  // Closed by its caller meanwhile, as when what it was saving is done (#3162): there's nothing left
  // to discard.
  const closed = props.open === false;
  if (closed && asking !== undefined) setAsking(undefined);
  // What closing the window asks about: not one that's closing, or whose answers main acts on.
  const counted = !closed && held === false;
  useLayoutEffect(() => {
    if (!counted) return undefined;
    const hasChanges = () => [...changed.current.values()].some((part) => !part.keptOnClose);
    openDialogs.add(hasChanges);
    return () => void openDialogs.delete(hasChanges);
  }, [counted]);
  // The question last asked, undefined for "Discard your changes?": kept while it closes.
  const [question, setQuestion] = useState<DiscardQuestion>();
  // The dialog's latest close, called on _Discard_: not the one of the render that asked.
  const close = useRef(onOpenChange);
  useLayoutEffect(() => {
    close.current = onOpenChange;
  });
  const discarded = useRef(false);
  const unsaved = useMemo<Unsaved>(
    () => ({
      held,
      report: (key, part) => {
        if (part === undefined) changed.current.delete(key);
        else changed.current.set(key, part);
      },
      changed: () => changed.current.size > 0,
      ask: (then) => {
        if (changed.current.size === 0) {
          then();
          return;
        }
        setQuestion(questionFor(changed.current));
        setAsking({ kind: "step", onDiscard: then });
      },
    }),
    [held],
  );
  return (
    <UnsavedContext.Provider value={unsaved}>
      <DialogPrimitive.Root
        data-slot="dialog"
        {...props}
        onOpenChange={(next) => {
          if (!next && held !== false) return;
          if (!next && unsaved.changed()) {
            setQuestion(questionFor(changed.current));
            setAsking({ kind: "close" });
            return;
          }
          onOpenChange?.(next);
        }}
      >
        {children}
      </DialogPrimitive.Root>
      <AlertDialog
        open={asking !== undefined}
        onOpenChange={(next) => {
          // Esc on the question keeps editing.
          if (!next) setAsking(undefined);
        }}
      >
        <AlertDialogContent
          // Discarded, or closed meanwhile, the focus goes back with the dialog, to what opened it; kept editing, to the
          // field the question was asked from.
          onCloseAutoFocus={(event) => {
            if (!discarded.current && !closed) return;
            discarded.current = false;
            event.preventDefault();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{question?.title ?? t("ui.unsaved.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {question?.description ?? t("ui.unsaved.description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            {/* The safe choice first, with the focus, as Theme Studio's question had it (4.10). */}
            <AlertDialogCancel>{t("ui.unsaved.keepEditing")}</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                discarded.current = true;
                const discard =
                  asking?.kind === "step" ? asking.onDiscard : () => close.current?.(false);
                setAsking(undefined);
                // Straight to the dialog's own close, or the step's way back: its changes stay
                // counted until it goes, so a dialog that stays open (busy applying) still asks
                // the next time.
                discard?.();
              }}
            >
              {t("ui.unsaved.discard")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </UnsavedContext.Provider>
  );
}

/** The button that opens the dialog; use `asChild` around a {@link Button}. */
export function DialogTrigger(props: ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

/** Closes the dialog; use `asChild` around a {@link Button}. */
export function DialogClose(props: ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

/**
 * A dialog's Cancel (#1444): the filled grey every Cancel has, "Cancel" unless named otherwise.
 * It calls the dialog's own `onClick` and is never Radix's Close, which goes through the dialog's
 * `onOpenChange` and would ask "Discard your changes?" (#1439): Cancel never asks.
 */
export function DialogCancel({
  children,
  ...props
}: Omit<ButtonProps, "variant" | "type" | "unavailable"> & {
  readonly onClick: () => void;
}) {
  const held = useContext(UnsavedContext)?.held ?? false;
  return (
    // Marked as the way out, for the footer rule's check (#1444). Off only while the dialog is held.
    <Button type="button" variant="secondary" data-way-out="" unavailable={held} {...props}>
      {children ?? t("ui.form.cancel")}
    </Button>
  );
}

/**
 * The one way out of a dialog with nothing to save (#1444): **Close**, in Cancel's filled grey.
 * Radix's Close, through the dialog's `onOpenChange`: such a dialog reports no changes, so it
 * asks first only if a part of it does, such as the name of an AI app being added.
 */
export function DialogCloseButton({
  children,
  ...props
}: Omit<ButtonProps, "variant" | "type" | "asChild" | "unavailable">) {
  return (
    <DialogPrimitive.Close asChild>
      <Button type="button" variant="secondary" data-way-out="" {...props}>
        {children ?? t("ui.close")}
      </Button>
    </DialogPrimitive.Close>
  );
}

/**
 * The dialog panel, over a dimmed backdrop, with a close button unless `showClose` is false. It
 * gives the focus back to what had it when it opened ({@link useReturnFocus}).
 *
 * `editsSite` says that it edits the site as it goes, each change a step (Theme Studio): Undo and
 * Redo with none of its text focused are then the site's. Behind any other dialog they do nothing
 * (#3262).
 */
export function DialogContent({
  className,
  children,
  showClose = true,
  editsSite = false,
  onOpenAutoFocus,
  onCloseAutoFocus,
  onInteractOutside,
  onEscapeKeyDown,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content> & {
  readonly showClose?: boolean;
  readonly editsSite?: boolean;
}) {
  // While the dialog puts its first focus in: Radix moves it straight after this event, in the
  // same task, so a microtask later it's done (#1731).
  const opening = useRef(false);
  const returnFocus = useReturnFocus({
    onOpenAutoFocus: (event) => {
      opening.current = true;
      queueMicrotask(() => {
        opening.current = false;
      });
      onOpenAutoFocus?.(event);
    },
    onCloseAutoFocus,
  });
  const unsaved = useContext(UnsavedContext);
  const held = unsaved === null || unsaved.held === false ? undefined : unsaved.held;
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay data-slot="dialog-overlay" className={dialogStyles.overlay} />
      <DialogPrimitive.Content
        className={cn(dialogStyles.content, className)}
        {...props}
        {...returnFocus}
        // After the caller's props, so none takes it off (Theme Studio's tabs hand down their own):
        // the command keys and macOS's menu bar find an open dialog by it (`lib/open-dialogs.ts`).
        data-slot="dialog-content"
        {...(editsSite ? { [EDITS_SITE_ATTRIBUTE]: "" } : {})}
        // Escape on a notice is the notice's (Sonner folds them away), not the dialog's (#1528).
        onEscapeKeyDown={(event) => {
          if (inToasts(event.target)) {
            event.preventDefault();
            return;
          }
          onEscapeKeyDown?.(event);
        }}
        onInteractOutside={(event) => {
          // A notice's Undo, clicked or focused, isn't outside the dialog (#1528).
          if (inToasts(event.target)) {
            event.preventDefault();
            return;
          }
          onInteractOutside?.(event);
          // With changes, the largest target on screen doesn't throw them away (#1439).
          if (unsaved?.changed() === true) event.preventDefault();
          // Nor does one held, whatever it holds (#3162).
          if (held !== undefined) event.preventDefault();
        }}
      >
        {children}
        {showClose && (
          // Named, with its key, on pointing and on the keyboard's focus (UI rules §8.4, #1743).
          <WithTooltip tooltip={held ?? withKeys(t("ui.close"), "Escape")}>
            <DialogPrimitive.Close
              // A way out, as Cancel and Close are: a form's field left for it shows no problem as
              // the dialog goes (#1756).
              data-way-out=""
              className="absolute top-2 right-2 inline-flex size-7 items-center justify-center rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:focus-ring aria-disabled:cursor-default aria-disabled:text-disabled [&_svg]:size-4"
              aria-label={t("ui.close")}
              aria-disabled={held !== undefined}
              // A dialog with nothing to focus before the X gives it the first focus, which
              // isn't the person reaching it: no tooltip then, as Radix opens one on any focus
              // whose default goes on. Pointing at it, or Tab, still shows it (#1731).
              onFocus={(event) => {
                if (opening.current) event.preventDefault();
              }}
            >
              <XIcon />
            </DialogPrimitive.Close>
          </WithTooltip>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

/** Title and description at the top of the dialog. */
export function DialogHeader({ className, ...props }: ComponentProps<"div">) {
  return (
    <div data-slot="dialog-header" className={cn(dialogStyles.header, className)} {...props} />
  );
}

/**
 * The dialog's buttons, at its bottom right, in this order (#1444, `docs/extending.md`): other
 * actions; {@link DialogCancel} or {@link DialogCloseButton}; Back, in a dialog of steps; then the
 * primary, last. A dialog with nothing to save ends with Close alone, one that finishes a task
 * with **Done** as its primary.
 */
export function DialogFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div data-slot="dialog-footer" className={cn(dialogStyles.footer, className)} {...props} />
  );
}

/** The dialog's title; required for screen readers. */
export function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(dialogStyles.title, className)}
      {...props}
    />
  );
}

/** A sentence under the title saying what the dialog is for. */
export function DialogDescription({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(dialogStyles.description, className)}
      {...props}
    />
  );
}
