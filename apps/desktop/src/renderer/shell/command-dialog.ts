import type { ReactNode } from "react";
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
    const open = request.useOpen() !== null;
    return render({ open, close, onOpenChange });
  }
  CommandDialog.displayName = `CommandDialog(${id})`;
  return disposers(
    ctx.windowDialogs.register({ id, component: CommandDialog, close }),
    ctx.commands.register({ ...command, run: () => request.open() }),
  ).dispose;
}
