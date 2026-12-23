import type { IpcMain } from "electron";
import type { ProjectSessionEvents } from "./project-session-events.js";
import type { PageEvents } from "./window-pages.js";

/**
 * A feature of the app (A12): the IPC calls it handles, what it does as a site opens, is saved and
 * closes, and as the editor's page goes, its work as Webforge quits but before the site closes, and
 * its last work before Webforge exits. `startApp` makes each one and wires all of them the same
 * way, so what a feature must do as its site closes, or before Webforge exits, is said where the
 * feature is, not in `app.ts`.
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
   * What it does as the editor's window loads its page again (a reload, a hand-off's) or goes
   * (closed, or its renderer gone), from each window's first load (#2682): such as ending what
   * waits on the page, or runs for it. Told in the order the features are listed; one that throws
   * is logged, and the others are still told.
   */
  readonly page?: PageEvents;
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

/** A feature with its name in the app's list (`APP_FEATURE_ORDER`), which quitting logs it by. */
export type NamedFeature<Feature = AppFeature> = {
  readonly name: string;
  readonly feature: Feature;
};

/**
 * A feature with calls only (#2003): what a group of features, such as the site's calls, builds its
 * parts as. The group registers each, and nothing else. A part with a `started`, `site`, `page`,
 * `closing` or `quit`, whether written in it or typed as an `AppFeature`, fails to compile here,
 * until it's listed in the app's features itself.
 */
export type CallsFeature = Required<Pick<AppFeature, "register">> & {
  readonly [Hook in Exclude<keyof AppFeature, "register">]?: never;
};
