import type { SiteDoc } from "@webforge/model";
import type { StoreApi } from "zustand/vanilla";
import type { AppInfo } from "../../shared/ipc-contract.js";
import type { WebforgeApi } from "../../shared/webforge-api.js";
import type { SettingsRegistry } from "../editor/settings-registry.js";
import type { RecentList } from "../start/recent-list.js";
import type { CommandRegistry } from "./commands.js";
import type { PreferencesStore } from "./preferences-store.js";
import type { WindowDialogRegistry } from "./window-dialogs.js";

/**
 * What the shell's own areas need (#2007): a window's way to main, its commands and dialogs, and
 * the app's name and version. No site, session or panels, so the start screen can give it too
 * (#2008's StartContext), and nothing `shellArea` imports pulls in the editor (#896): the
 * dependency rule `renderer-shell-area-no-editor` holds it, so this file names no editor type.
 */
export type ShellContext = {
  readonly api: WebforgeApi;
  readonly commands: CommandRegistry;
  readonly windowDialogs: WindowDialogRegistry;
  readonly info: AppInfo;
  /**
   * Whether a site is open (#2008): what the shell's areas do differently in the editor and on the
   * start screen follows it (the shortcut sheet's keys for text and Layers, AI apps working on the
   * open site without asking). Fixed for the window's life: the editor always has a site, and the
   * start screen never does.
   */
  readonly siteOpen: boolean;
};

/**
 * An area of the shell's own (#2007), as an editor area is (`Area` in `editor/areas.ts`) but on
 * {@link ShellContext} alone, or on {@link StartContext} for one the start screen lists too
 * (`ShellArea<StartContext>`, #2008): it provides and uses no service, so it goes in the window's
 * list as it is, and the start screen's.
 */
export type ShellArea<Context extends ShellContext = ShellContext> = {
  /** A name for the area, unique in its list. */
  readonly id: string;
  /** Registers the area on `ctx`; returns how to remove what it registered. */
  readonly register: (ctx: Context) => () => void;
};

/** The document of the site open in the window, to read and follow. */
export type OpenSite = Pick<StoreApi<SiteDoc>, "getState" | "subscribe">;

/**
 * What the start screen gives its areas (#2008), and the editor's window gives too: the shell's
 * context, and the person's preferences and the window's Settings dialog, which the app's own
 * Settings parts register into. `settings-registry` is one of the editor's helpers the start
 * screen's areas may use, as it imports nothing of the editor (`renderer-shell-leaves-stay-leaves`).
 */
export type StartContext = ShellContext & {
  readonly preferences: PreferencesStore;
  readonly settings: SettingsRegistry;
  /** The recent sites, which File › Open Recent and the start screen's Recent list show (3.18). */
  readonly recentSites: RecentList;
  /** The open site, whose name File › Open Recent follows (#3147); none on the start screen. */
  readonly openSite: OpenSite | undefined;
  /** Starts the window over with the site just created or opened: it loads it (1.8). */
  readonly startOver: () => void;
};
