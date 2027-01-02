import { t } from "@webforge/i18n";
import { sameJson } from "@webforge/model";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { cn } from "../../lib/cn.js";
import { BusyButton } from "../ui/busy-button.js";
import { Button } from "../ui/button.js";
import {
  Dialog,
  DialogCancel,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  useAskBeforeDiscarding,
  useUnsavedChanges,
} from "../ui/dialog.js";
import { useShownAfterDelay } from "../ui/loading.js";
import { useOpeningKey } from "../ui/use-opening-key.js";
import { Form } from "./form-engine.js";
import type { FormSpec, FormValues } from "./form-spec.js";
import { type FormChanged, heldTooLong, useForm } from "./use-form.js";

/**
 * What a form's save returns: nothing, or a promise the form holds its Save on until it settles
 * (#2522). Written once, for the form dialog and every form that hands its save on to it. `void`,
 * not `undefined`: the dialogs pass on their own saves, which return `void`.
 */
// biome-ignore lint/suspicious/noConfusingVoidType: a callback's return, used only if a promise.
export type FormSaveReturn = void | Promise<unknown>;

/** Props of {@link FormDialog}. */
export type FormDialogProps<V extends FormValues, Out> = {
  readonly open: boolean;
  readonly title: string;
  /** What the dialog is for, read out with the title; already translated. */
  readonly description?: string;
  /** The button that saves ("Save", "Add Page"); already translated. */
  readonly confirm: string;
  readonly spec: FormSpec<V, Out>;
  /** The values it starts from, each time it opens. */
  readonly initial: V;
  /** What its tabs are, for screen readers; for a form with groups. */
  readonly groupsLabel?: string;
  /** The tab it opens on; its first when left out. */
  readonly initialGroup?: string;
  /** Wide, for a form with tabs (Site Settings); the dialogs' width otherwise. */
  readonly size?: "md" | "lg" | "xl";
  /** Beside the close button: a **?** for the dialog (5.4b). */
  readonly help?: ReactNode;
  /** At the top of a group's tab: a **?** for that section (5.4b). */
  readonly groupHelp?: (group: string) => ReactNode;
  /**
   * Whether its fields keep the most room they've taken while it's open, so a choice that shows
   * fewer fields (a link's type) doesn't shorten the dialog and move its buttons (#1441). A choice
   * that shows more still grows it, downward.
   */
  readonly keepHeight?: boolean;
  /**
   * Saving: the checked value, and what the person changed (its groups and its fields), for the
   * one undo step the app records. A form on something that can change while it's open (an AI app
   * working on the site) writes only the fields changed (#3126). The dialog doesn't close by itself.
   * A save that waits on something (main, a web host) returns its promise: until it settles,
   * either way, another Save does nothing, and after a second Save shows it's busy (#2522). A
   * rejection only frees Save: it's said and logged by whoever returned the promise, never here.
   */
  readonly onSave: (output: Out, changed: FormChanged) => FormSaveReturn;
  readonly onCancel: () => void;
  /**
   * Told whether a value differs from where the form started, as it opens and as that changes, by
   * the rule "Discard your changes?" asks by: for a dialog whose subject can go while it's open, to
   * say that what was typed went with it (#3126).
   */
  readonly onChanged?: (changed: boolean) => void;
  /**
   * Why the last Save was refused by what it went to (#1737), such as the publish destinations a
   * read-only site can't change: said beside the buttons, as "Fix what's marked" is, until a value
   * changes. A new object each refusal, so the same words said twice show again.
   */
  readonly refused?: { readonly message: string } | undefined;
};

/**
 * A dialog of one form (2.21, B4): its title, the form's fields (`Form`), and Cancel and the
 * confirm button. Enter saves. A field's problem shows as the focus leaves it (UR-3, #1756). A
 * form that holds Save (`holdSave`) keeps it off, saying why, until its values pass; others show
 * what to fix when Save is pressed. Dialogs
 * declare a {@link FormSpec} instead of drawing their own fields. In a window too short for the
 * whole form, the fields scroll between the title and the buttons, which stay in view (#1172).
 * With a side nav (`size="xl"`, Settings) it keeps one height whichever section is shown, no
 * taller than the window allows, and only the section's fields scroll (#1409). With a value
 * changed, a click outside doesn't close it, and Esc or the X asks "Discard your changes?" (#1439);
 * Cancel closes it without asking.
 */
export function FormDialog<V extends FormValues, Out>({
  open,
  size = "md",
  onCancel,
  help,
  ...body
}: FormDialogProps<V, Out>) {
  const opening = useOpeningKey(open);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      {/*
        The content is drawn afresh for each opening, so the form starts from `initial` every time,
        also when it's opened again while the last is still fading out (#2832). It focuses the first
        field with its text selected, so typing replaces it (renaming).
      */}
      <DialogContent
        key={opening}
        className={cn(
          // A column, so the form can shrink to the window and scroll its fields (#1172).
          "flex flex-col",
          size === "lg" && "sm:max-w-2xl",
          // A form with a side nav (LF-12's Settings): one height for every section (#1409).
          size === "xl" &&
            "[--dialog-height:min(44rem,var(--dialog-max-height))] h-(--dialog-height) sm:max-w-3xl",
        )}
        // A form on tabs across its top (Page Settings, #1443): the first field of the tab shown,
        // not its tab, so typing still goes into it. A side nav's (Settings') keeps its own.
        onOpenAutoFocus={(event) => {
          const content = event.target instanceof HTMLElement ? event.target : null;
          const field = content
            ?.querySelector('[role="tablist"][aria-orientation="horizontal"]')
            ?.closest('[data-slot="form-fields"]')
            ?.querySelector<HTMLElement>(
              '[role="tabpanel"][data-state="active"] :is(input, textarea, select):not(:disabled)',
            );
          if (field === null || field === undefined) return;
          event.preventDefault();
          field.focus();
          if (field instanceof HTMLInputElement) field.select();
        }}
      >
        <FormDialogBody {...body} exit={{ kind: "cancel", run: onCancel }} />
        {/* Last, so the dialog's first field still takes the focus as it opens. */}
        {help === undefined ? null : <div className="absolute top-2.5 right-9">{help}</div>}
      </DialogContent>
    </Dialog>
  );
}

/**
 * The room `fields` may keep inside its dialog in the window as it now is: the dialog's greatest
 * height (`--dialog-fit-height` or `--dialog-height`) less the rest of the dialog. `undefined`
 * where the page isn't laid out (a test's DOM).
 */
function roomFor(fields: HTMLElement): number | undefined {
  const dialog = fields.closest<HTMLElement>('[role="dialog"]');
  const view = fields.ownerDocument.defaultView;
  if (dialog === null || view === null) return undefined;
  const style = view.getComputedStyle(dialog);
  const most = Number.parseFloat(style.maxHeight);
  if (!Number.isFinite(most)) return undefined;
  // The whole dialog's content, laid out, though it may scroll; its edges, which its height counts.
  const edges =
    Number.parseFloat(style.borderTopWidth) + Number.parseFloat(style.borderBottomWidth);
  const rest = dialog.scrollHeight + (Number.isFinite(edges) ? edges : 0) - fields.offsetHeight;
  return Math.max(0, most - rest);
}

/**
 * The tallest the element given to its ref has been since it mounted, as its `min-height`, for
 * {@link FormDialogProps.keepHeight}: none when `keep` is false. A window resized keeps it, so the
 * dialog changes height between its choices neither before nor after; only where the window is now
 * too short for it is it cut to what fits (#1715).
 */
function useKeptHeight(keep: boolean) {
  // A callback ref, kept as state: the element to watch, once it's drawn.
  const [element, ref] = useState<HTMLDivElement | null>(null);
  const [height, setHeight] = useState<number | undefined>(undefined);
  useEffect(() => {
    const view = element?.ownerDocument.defaultView;
    if (!keep || element === null || view === null || view === undefined) return undefined;
    const observer = new view.ResizeObserver((entries) => {
      // Its laid-out height, not as drawn: the dialog opens zoomed to 95%, which a bounding box
      // would keep, and its end changes no size to report the real one.
      const now = entries[0]?.borderBoxSize[0]?.blockSize ?? element.offsetHeight;
      setHeight((kept) => (kept === undefined || now > kept ? now : kept));
    });
    observer.observe(element);
    const fit = () => {
      const room = roomFor(element);
      if (room !== undefined)
        setHeight((kept) => (kept === undefined ? kept : Math.min(kept, room)));
    };
    view.addEventListener("resize", fit);
    return () => {
      observer.disconnect();
      view.removeEventListener("resize", fit);
    };
  }, [keep, element]);
  return [ref, height === undefined ? undefined : { minHeight: height }] as const;
}

/** Props of {@link FormPane}: a {@link FormDialog}'s, with Back for Cancel. */
export type FormPaneProps<V extends FormValues, Out> = Omit<
  FormDialogProps<V, Out>,
  "open" | "size" | "help" | "onCancel"
> & {
  /** Back to the step before, in the dialog it's drawn in; asked first when a value changed. */
  readonly onBack: () => void;
};

/**
 * A {@link FormDialog}'s form as a step inside another dialog (#1456), such as Publish's web host:
 * its title and description become the dialog's, and it ends with **Back** where a form dialog has
 * Cancel. Back asks "Discard your changes?" first when a value changed, as Esc does, and goes back
 * on _Discard_. Esc and the X close the whole dialog, asking first in the same way. Its first field
 * takes the focus as it's drawn. Draw it inside a `DialogContent` laid out as a column
 * (`flex flex-col`), so its fields can scroll. It's for a later step, not a dialog's first: the
 * dialog's own opening focus, and where the focus goes back to as it closes, come from that step.
 * After Back, the dialog places the focus (on what opened the form).
 */
export function FormPane<V extends FormValues, Out>({ onBack, ...body }: FormPaneProps<V, Out>) {
  return <FormDialogBody {...body} exit={{ kind: "back", run: onBack }} />;
}

/** How a form is left without saving: its dialog's Cancel, or Back to the step before it. */
type FormExit = { readonly kind: "cancel" | "back"; readonly run: () => void };

function FormDialogBody<V extends FormValues, Out>({
  title,
  description,
  confirm,
  spec,
  initial,
  groupsLabel,
  initialGroup,
  groupHelp,
  keepHeight = false,
  onSave,
  onChanged,
  refused,
  exit,
}: Omit<FormDialogProps<V, Out>, "open" | "size" | "help" | "onCancel"> & {
  readonly exit: FormExit;
}) {
  const form = useForm(spec, initial);
  const ask = useAskBeforeDiscarding();
  // A step's first field takes the focus as it's drawn, after its title (#1456); a dialog's own
  // opening focuses its form dialog's.
  const formRef = useRef<HTMLFormElement | null>(null);
  const step = exit.kind === "back";
  useEffect(() => {
    if (!step) return;
    // As a dialog's own opening focuses: the first field shown, its text selected.
    const first = [
      ...(formRef.current?.querySelectorAll<HTMLElement>(
        '[data-slot="form-fields"] :is(input:not([type="hidden"]), textarea, select):not(:disabled)',
      ) ?? []),
    ].find((field) => field.closest("[hidden]") === null);
    first?.focus();
    if (first instanceof HTMLInputElement) first.select();
  }, [step]);
  // With a value changed, a click outside leaves it open, and Esc or the X asks first (#1439).
  useUnsavedChanges(form.changed);
  useEffect(() => onChanged?.(form.changed), [onChanged, form.changed]);
  const [keptRef, keptStyle] = useKeptHeight(keepHeight);
  // Whether Save was tried: a check the form's own content ran (Test Connection) isn't a save.
  const [saveTried, setSaveTried] = useState(false);
  // A refusal is said until a value changes: the values it was refused for.
  const [refusedFor, setRefusedFor] = useState<{
    readonly refusal: NonNullable<typeof refused>;
    readonly values: V;
    readonly count: number;
  }>();
  if (refused !== undefined && refusedFor?.refusal !== refused) {
    setRefusedFor({ refusal: refused, values: form.values, count: (refusedFor?.count ?? 0) + 1 });
  }
  // A save under way (#2522): the ref holds a second submit at once, before a render could; the
  // state draws Save busy once it has taken a while.
  const saving = useRef(false);
  const [underWay, setUnderWay] = useState(false);
  const busy = useShownAfterDelay(underWay);
  // Why Save is held, if the form holds it: `false` while it can save. A text too long is said
  // alike in every such form, from the schema's limit (#2231); the rest is the form's own.
  const held =
    spec.holdSave === undefined
      ? undefined
      : (heldTooLong(spec, form.values, form.problems) ??
        spec.holdSave(form.values, form.problems));
  const refusal =
    refusedFor !== undefined && sameJson(refusedFor.values, form.values)
      ? refusedFor.refusal.message
      : undefined;
  return (
    <form
      ref={formRef}
      className="flex min-h-0 flex-1 flex-col gap-3"
      // What to fix shows in the editor's own words, never the browser's bubble.
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (saving.current) return;
        setSaveTried(true);
        const saved = form.submit();
        if (!saved.ok) return;
        const result = onSave(saved.output, saved.changed);
        if (!(result instanceof Promise)) return;
        saving.current = true;
        setUnderWay(true);
        const done = () => {
          saving.current = false;
          setUnderWay(false);
        };
        result.then(done, done);
      }}
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        {description === undefined ? null : <DialogDescription>{description}</DialogDescription>}
      </DialogHeader>
      {/*
        The fields scroll; the title and the buttons don't (#1172). It reaches the dialog's edges,
        so its scroll bar is at the edge and a field's focus ring isn't cut off. A form with a side
        nav fills it, and scrolls its section's fields itself, the nav staying put (#1409).
      */}
      <div
        // Positioned, so what's positioned in its fields is held here, not by the `fixed` dialog,
        // which would scroll itself too (#1437).
        data-slot="form-fields"
        ref={keptRef}
        style={keptStyle}
        className="relative -mx-4 -my-1 flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-1"
      >
        <Form
          form={form}
          {...(groupsLabel === undefined ? {} : { groupsLabel })}
          {...(initialGroup === undefined ? {} : { initialGroup })}
          {...(groupHelp === undefined ? {} : { groupHelp })}
        />
      </div>
      {/*
        The buttons stay on the footer's bottom line: a message beside them that runs to more lines
        grows the footer upward, never moving Back and Save under the pointer (#1441, #1737).
      */}
      <DialogFooter className="sm:items-end">
        {/*
          After a Save that couldn't: why nothing happened, read out at once. Beside the buttons,
          not above them, so it moves nothing under the pointer (#1441).
        */}
        {saveTried && form.issues.length > 0 ? (
          <p
            role="alert"
            className="m-0 flex min-h-7 min-w-0 flex-1 items-center text-xs text-destructive-text"
          >
            {t("ui.form.fixErrors")}
          </p>
        ) : refusal === undefined ? null : (
          // Refused by what it was saved to: said where the person is looking (#1737).
          <p
            // A new alert for each refusal, so the same words said again are read out again.
            key={refusedFor?.count}
            role="alert"
            className="m-0 flex min-h-7 min-w-0 flex-1 items-center text-xs text-destructive-text"
          >
            {refusal}
          </p>
        )}
        {exit.kind === "back" ? (
          // Back, not a way out: the dialog stays open (#1444's order puts it before the primary).
          <Button type="button" variant="secondary" onClick={() => ask(exit.run)}>
            {t("ui.form.back")}
          </Button>
        ) : (
          <DialogCancel onClick={exit.run} />
        )}
        {/* Off, saying why, while a form that holds Save can't be saved (#1756). Unavailable, it
            ignores its click, Enter's in a field included, so nothing is sent; but that click is
            still a Save tried, so every problem shows, the first focused, and the footer says why
            (ui-rules 9.3). Given only to such a form, and then for good, so it never remounts. */}
        <BusyButton
          type="submit"
          // Busy, not off: nothing for the person to fix.
          busy={busy}
          {...(held === undefined
            ? {}
            : {
                unavailable: held,
                onClickCapture: () => {
                  if (held === false) return;
                  setSaveTried(true);
                  form.validate();
                },
              })}
        >
          {confirm}
        </BusyButton>
      </DialogFooter>
    </form>
  );
}
