import type { IpcMain } from "electron";
import type { ProjectSessionEvents } from "./project-session.js";

/**
 * A feature of the app (A12): the IPC calls it handles, what it does as a site opens, is saved and
 * closes, its work as Webforge quits before the site closes, and its last work before it exits. `startApp` makes each one and wires all of them
 * the same way, so what a feature must stop when its site closes, or finish before Webforge exits,
 * is said where the feature is, not in three places of `app.ts`.
 */
export type AppFeature = {
  /** Registers its IPC handlers, and any scheme it answers, once Electron is ready. */
  register?(ipc: Pick<IpcMain, "handle">, isTrustedSender: (senderUrl: string) => boolean): void;
  /**
   * Once the editor's window has opened, with the site Webforge was started with (#985): what may
   * wait until then, such as a worker the canvas will want or a check for an update.
   */
  started?(): void;
  /**
   * What it does as sites open, are saved and close, a site a hand-off replaced included. Told in
   * the order the features are listed; one that throws is logged, and the others are still told.
   */
  readonly site?: ProjectSessionEvents;
  /**
   * Its work as Webforge quits, before the site closes (#2003): such as stopping what could still
   * reach the site, or clearing what it put on the clipboard. Awaited one feature after another,
   * in the order the features are listed, each for at most a couple of seconds; one that fails or
   * runs out of time is logged, and the next still runs, then the site closes.
   */
  closing?(): Promise<void>;
  /** Its last work, awaited once the site has closed and before Webforge exits. */
  quit?(): Promise<void>;
};
