import { reportLater, runEach } from "@webforge/errors";
import type { HistoryCommand, HistoryCommandHandler } from "../canvas-engine.js";

/**
 * Gives `command` (Undo, Redo or Esc's cancel) to every handler a canvas registered, each even when
 * one before it throws (#2461), as `deferredCommands` runs its held actions (#2437). True if any
 * that returned handled it: the keydown needs that to stop Esc. Their errors are thrown afterwards,
 * each on a tick of its own ({@link reportLater}), never swallowed and never in place of the result.
 */
export function runHistoryHandlers(
  handlers: Iterable<HistoryCommandHandler>,
  command: HistoryCommand,
): boolean {
  let handled = false;
  reportLater(
    // A copy: a Set visits what's added to it during the walk, so a handler that subscribes again
    // while it runs would get the same command twice. Deliberately unlike the history's stores
    // (`createTellingStore`), which tell their listeners as they are while they go: React
    // unsubscribes a component as it unmounts, and a copy would still tell it (#2491).
    runEach([...handlers], (handler) => {
      if (handler(command) === true) handled = true;
    }),
  );
  return handled;
}
