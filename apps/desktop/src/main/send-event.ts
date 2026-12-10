import type { EventArgs, IpcEvent } from "../shared/ipc-event.js";

// The one place main sends a message to a window (#1986): `tools/biome/no-raw-ipc-send.grit` fails
// the lint at a `webContents.send` anywhere else in main, so every message is typed by its event.

/** A window main can send a message to: a `BrowserWindow`, or a test's stand-in for one. */
export interface EventTarget {
  readonly webContents: { send(channel: string, ...args: unknown[]): void };
}

/**
 * Sends `event` to `target` with `args`, which its schema types: a wrong argument fails to compile.
 * With no window (`undefined`, `null`) it does nothing, as a window that has closed can't hear it.
 */
export function sendEvent<E extends IpcEvent>(
  target: EventTarget | null | undefined,
  event: E,
  ...args: EventArgs<E>
): void {
  target?.webContents.send(event.channel, ...args);
}
