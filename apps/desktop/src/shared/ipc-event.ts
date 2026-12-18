import type { z } from "zod";

/**
 * A message the main process sends to a window (#1986): the only direction `invoke` can't cover.
 * Each `xEvents` object (`appEvents`, `siteEvents`…) is a record of these, checked with `satisfies`.
 * Main sends one with `sendEvent` (`main/send-event.ts`), and the preload listens with `listen`
 * (`createListen` in `preload/api/call.ts`), so the arguments are typed by `args` at both ends.
 */
export interface IpcEvent {
  /** The channel it travels on, `<domain>:<event>`. */
  readonly channel: string;
  /** Its arguments' schema: the preload drops a message that doesn't match it. */
  readonly args: z.ZodTuple;
}

/** The arguments `event` is sent with, as its schema types them. */
export type EventArgs<E extends IpcEvent> =
  z.input<E["args"]> extends infer A extends readonly unknown[] ? A : never;
