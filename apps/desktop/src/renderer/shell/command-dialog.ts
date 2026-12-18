import { type ReactNode, useCallback, useState } from "react";
import { disposers } from "../editor/disposers.js";
import type { CommandRegistry } from "./commands.js";
import { createDialogRequest, type DialogRequest } from "./dialog-request.js";
import type { WindowDialogRegistry } from "./window-dialogs.js";

/** A command, as `commands.register` takes it, without what it runs. */
type CommandWithoutRun = WithoutRun<Parameters<CommandRegistry["register"]>[0]>;

/** `T` without `run`, each of a union's members on its own, so each keeps its own rules. */
type WithoutRun<T> = T extends unknown ? Omit<T, "run"> : never;

/** What a dialog that its command opens is drawn with (see {@link registerCommandDialog}). */
export type CommandDialogProps = {
  /** Whether it's open. */
  readonly open: boolean;
  /** Closes it, as its own Cancel or Escape does. */
  readonly close: () => void;
  /** Opens or closes it, as a dialog's `onOpenChange` says. */
  readonly onOpenChange: (open: boolean) => void;
  /**
   * This opening, a new one each time it's opened, its command run again while it's open
   * included, or `null` while it's closed: what a dialog that reads something as it opens keys
   * on, with `useLoaded` for what it reads and {@link useOpeningState} for what its actions answer.
   */
  readonly opened: object | null;
};

/** Where {@link registerCommandDialog} registers the dialog and its command. */
export type CommandDialogContext = {
  readonly commands: Pick<CommandRegistry, "register">;
  readonly windowDialogs: Pick<WindowDialogRegistry, "register">;
};

/**
 * Registers a window dialog and the command that opens it (#2007), the steps an area otherwise
 * writes out each time: the dialog's open state, the dialog drawn from it, the command, and one
 * remover that takes both away. `request` is the dialog's state, for an area that also opens it
 * from somewhere else (a toast's button); one is made if not.
 */
export function registerCommandDialog(
  ctx: CommandDialogContext,
  {
    id,
    command,
    render,
    request = createDialogRequest(),
  }: {
    /** The dialog's id among the window's dialogs. */
    readonly id: string;
    /** The command that opens it, as `commands.register` takes it, without `run`. */
    readonly command: CommandWithoutRun;
    /** Draws the dialog. */
    readonly render: (props: CommandDialogProps) => ReactNode;
    /** Its state, to open it from somewhere else too; made here when left out. */
    readonly request?: DialogRequest;
  },
): () => void {
  const close = () => request.close();
  const onOpenChange = (open: boolean) => (open ? request.open() : request.close());
  function CommandDialog() {
    const opened = request.useOpen();
    return render({ open: opened !== null, close, onOpenChange, opened });
  }
  CommandDialog.displayName = `CommandDialog(${id})`;
  return disposers(
    ctx.windowDialogs.register({ id, component: CommandDialog, close }),
    ctx.commands.register({ ...command, run: () => request.open() }),
  ).dispose;
}

/**
 * What a dialog's action answered, in the opening it started in (#2528): `[value, set]`. `value`
 * is what `set` last kept in this opening, `opened` ({@link CommandDialogProps}), and `undefined`
 * in a new one: opened again, or its command run again while it's open. As it closes (`opened`
 * is `null`) it keeps the last opening's, so the dialog doesn't change while it fades out, as
 * `useLoaded`'s content doesn't. `set` belongs to the opening of the render it came from, and
 * keeps nothing once another opening, or the close, has been drawn: an answer that comes after
 * the dialog was closed (a report saved, a log cleared) says nothing in the next opening, nor puts
 * out what that opening said.
 *
 * The opening drawn is kept with the value as the dialog draws, as `useLoaded` keeps its key, so
 * there's no moment, between a new opening's draw and its effects, when a late answer gets in.
 * `createGenerations` (`editor/generations.ts`) does this for a controller's store, whose work
 * ends at one call; a component has no such moment for every way an opening ends (a close,
 * Escape, its command run again while open). What the dialog reads as it opens is `useLoaded`'s,
 * keyed on `[opened]` (#2009).
 */
export function useOpeningState<T>(
  opened: object | null,
): readonly [T | undefined, (change: OpeningChange<T>) => void] {
  const [kept, setKept] = useState<OpeningKept<T>>(() => ({ at: opened, value: undefined }));
  let shown = kept;
  if (kept.at !== opened) {
    // A new opening starts with nothing said; a close keeps what the last one said.
    shown = { at: opened, value: opened === null ? kept.value : undefined };
    setKept(shown);
  }
  // The same for the whole opening, so an effect that keeps what it hears can depend on it.
  const set = useCallback(
    (change: OpeningChange<T>) => {
      if (opened === null) return;
      setKept((now) =>
        now.at !== opened
          ? now
          : {
              at: opened,
              value:
                typeof change === "function"
                  ? (change as (now: T | undefined) => T)(now.value)
                  : change,
            },
      );
    },
    [opened],
  );
  return [shown.value, set];
}

/** What {@link useOpeningState} keeps: the opening drawn last, and what was said in it. */
type OpeningKept<T> = { readonly at: object | null; readonly value: T | undefined };

/** What {@link useOpeningState}'s `set` takes: a value, or how to make one from this opening's. */
export type OpeningChange<T> = T | ((now: T | undefined) => T);
