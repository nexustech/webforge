import { z } from "zod";
import type { ApiOf, DomainApi } from "../ipc-api.js";
import type { IpcEvent } from "../ipc-event.js";

/** A help page's id: its file name in `docs/help/` without `.md` (HP-2). */
const helpPageIdSchema = z
  .string()
  .max(60)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

/** The most a Help target's `search` holds, in UTF-16 code units, as `.max` counts (#1938). */
export const HELP_SEARCH_MOST = 200;

/**
 * Where Help opens (5.4b): a page and maybe a heading on it, as `@webforge/help`'s anchors are
 * (`site-check` and `tips`). Without a page, the contents. With `search`, what the search box
 * holds: Search Commands' *Search help for “…”* opens Help searching what was typed (#1938).
 */
export const helpTargetSchema = z.strictObject({
  page: helpPageIdSchema.optional(),
  anchor: z
    .string()
    .max(100)
    .regex(/^[\p{L}\p{N}_-]+$/u)
    .optional(),
  search: z.string().max(HELP_SEARCH_MOST).optional(),
});

/** See {@link helpTargetSchema}. */
export type HelpTarget = z.infer<typeof helpTargetSchema>;

/** The editor's look, which the Help window follows. */
export const helpThemeSchema = z.enum(["dark", "light"]);

/**
 * IPC channels of the `help` domain (`help:*`), between the main process and two renderers: the
 * editor window opens Help, and the Help window (5.4b, HP-10) opens a page on the web in the
 * browser. Each renderer may call only its own (`main/help-window.ts`).
 */
export const helpChannels = {
  /**
   * Opens the Help window at `target`, or brings it to the front there if it's open. From the
   * editor window only. False if it couldn't.
   */
  open: {
    channel: "help:open",
    request: z.tuple([helpTargetSchema]),
    response: z.boolean(),
  },
} as const;

/**
 * The Help window's own calls (#1987), keyed by `window.webforgeHelp`'s method names: apart from
 * {@link helpChannels}, which the editor window makes, as main registers each for its own window.
 */
export const helpWindowChannels = {
  /**
   * Opens an `https://` page a help page links to in the default browser: never plain `http://`,
   * which can be read or changed on the way, nor a page on this computer (5.6). From the Help
   * window only. False if it couldn't.
   */
  openExternal: {
    channel: "help:open-external",
    request: z.tuple([z.url({ protocol: /^https$/ }).max(2048)]),
    response: z.boolean(),
  },
} as const;

/** Messages the main process sends to the Help window. Its preload checks each one's arguments. */
export const helpEvents = {
  /** Show this page and heading: the window was opened again (5.4b). */
  show: { channel: "help:show", args: z.tuple([helpTargetSchema]) },
  /** The editor's look changed (View › Use Light/Dark Appearance). */
  theme: { channel: "help:theme", args: z.tuple([helpThemeSchema]) },
} as const satisfies Record<string, IpcEvent>;

/** `window.webforge.help`, the editor window's. One method for each of its calls (#1987). */
export type HelpApi = ApiOf<typeof helpChannels>;

/** `window.webforgeHelp`, the Help window's whole API: its calls, and the pages and looks main sends. */
export type HelpWindowApi = DomainApi<
  typeof helpWindowChannels,
  {
    /** Calls `show` whenever Help is opened again at another page. Returns a stop function. */
    readonly onShow: (show: (target: HelpTarget) => void) => () => void;
    /** Calls `apply` whenever the editor's look changes. Returns a stop function. */
    readonly onTheme: (apply: (theme: z.infer<typeof helpThemeSchema>) => void) => () => void;
  }
>;
