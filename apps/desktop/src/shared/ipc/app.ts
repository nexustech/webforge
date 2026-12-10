import { languageTagSchema } from "@webforge/model";
import { z } from "zod";
import { type Diagnostics, diagnosticsSavedSchema, diagnosticsSchema } from "../diagnostics.js";
import {
  type ErrorDetails,
  errorDetailsSchema,
  type RendererErrorKind,
  rendererErrorKindSchema,
} from "../error-details.js";
import type { IpcEvent } from "../ipc-event.js";
import { type EditorUsage, editorUsageSchema } from "../usage.js";

/** Information about the running app. */
const appInfoSchema = z.object({
  name: z.string().min(1),
  version: z.string().min(1),
});

/** Information about the running app. */
export type AppInfo = z.infer<typeof appInfoSchema>;

/** Where a handled failure happened, by area and action: `clipboard.paste`, `command.edit.undo`. */
export const failureContextSchema = z.string().regex(/^[a-z][a-zA-Z0-9.-]{0,63}$/);

/** An error as `errorCode` gives it: a name, and maybe a code (`Error ENOENT`), or a type. */
const failureCodeSchema = z.string().regex(/^[A-Za-z0-9_.:-]{1,64}(?: [A-Za-z0-9_.:-]{1,64})?$/);

/** A command's id, as the renderer's registry names it (`edit.undo`, `site.settings`). */
const commandIdSchema = z.string().regex(/^[a-z][a-zA-Z0-9.-]{0,63}$/);

/** The menus macOS's menu bar takes from the renderer: the application menu (`app`), then five. */
const NATIVE_MENU_KINDS = ["app", "file", "edit", "view", "site", "help"] as const;

/**
 * The longest label of a native menu's item, in UTF-16 units: well past the 240 characters the
 * renderer sends at most (`native-menus.ts`), an emoji's several units each included (#1739).
 */
const NATIVE_LABEL_MAX = 1000;

/** One item of a native submenu: the renderer's command, as its menus show it (3.18). */
const nativeSubmenuItemSchema = z.strictObject({
  id: commandIdSchema,
  /**
   * As its menus show it: Undo names its step there, which can hold two names of up to 100
   * characters ("Undo Renamed “…” to “…”", #1739), so well over 80. A label past the limit would
   * have main refuse every menu, leaving the menu bar as it was.
   */
  label: z.string().min(1).max(NATIVE_LABEL_MAX),
  /** Its shortcut as Electron writes accelerators (`CmdOrCtrl+Shift+Z`), shown only. */
  accelerator: z.string().max(40).optional(),
  enabled: z.boolean(),
  /** Why it's disabled, already translated (#1010): shown under its label. */
  reason: z.string().min(1).max(120).optional(),
  /** After a separator: Clear Recent at the foot of Open Recent, or a menu's next group (#1016). */
  separated: z.literal(true).optional(),
});

/**
 * One item of a native menu: the renderer's command, as its menus show it (LF-13), or the item
 * that opens a submenu of them (File › Open Recent, 3.18). Submenus go one level deep.
 */
const nativeMenuItemSchema = nativeSubmenuItemSchema.extend({
  submenu: z.array(nativeSubmenuItemSchema).min(1).max(20).optional(),
});

/** The renderer's menus (File, Edit, View, Site, Help), for macOS's menu bar (LF-13). */
const nativeMenusSchema = z
  .array(
    z.strictObject({
      // `app`: the application menu, macOS's first (Webforge › Settings…).
      id: z.enum(NATIVE_MENU_KINDS),
      label: z.string().min(1).max(40),
      items: z.array(nativeMenuItemSchema).max(100),
    }),
  )
  // One of each kind at most.
  .max(NATIVE_MENU_KINDS.length);

/** The renderer's menus, as macOS's menu bar shows them. */
export type NativeMenus = z.infer<typeof nativeMenusSchema>;

/**
 * The pages on other websites the app opens by name: Site Check's guides (3.17, SEO-7), and
 * OpenRouter's page for adding credit, from the assistant's *out of credit* (5.20, OL-5). Main
 * knows their fixed addresses, so the renderer can't open any other.
 */
const GUIDES = ["businessProfile", "searchConsole", "openRouterCredits"] as const;

/** One of {@link GUIDES}. */
export type Guide = (typeof GUIDES)[number];

/** One package the app ships, as the Open-Source Licences screen lists it (5.3, C1). */
const noticeSchema = z.strictObject({
  name: z.string().min(1).max(214),
  version: z.string().min(1).max(256),
  /** Its licence, as its package names it: an SPDX expression, usually. */
  licence: z.string().min(1).max(500),
  /** Its home page or repository. */
  homepage: z
    .url({ protocol: /^https?$/ })
    .max(2048)
    .optional(),
  /** Its licence and notice files, as the package ships them. */
  text: z.string().max(500_000).optional(),
});

/** One package the app ships, with its licence. */
export type Notice = z.infer<typeof noticeSchema>;

/**
 * The third-party notices the build writes beside the app (`notices/notices.json`, 5.3): every
 * package it ships, by name.
 */
export const noticesFileSchema = z.strictObject({
  packages: z.array(noticeSchema).max(5000),
});

/** The app's packages and their licences; `failed` when the notices couldn't be read. */
const licencesResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("listed"), packages: noticesFileSchema.shape.packages }),
  z.strictObject({ status: z.literal("failed") }),
]);

/** What `listLicences` gives. */
export type LicencesResult = z.infer<typeof licencesResultSchema>;

/** The longest message Report a Problem takes (OL-10): a few paragraphs, as a form takes them. */
export const REPORT_TEXT_MAX = 6000;

/** Where Report a Problem sends a report from (OL-10): a GitHub issue, or an email. */
const reportRouteSchema = z.enum(["issue", "mail"]);

/** Where Report a Problem can send a report from (OL-10), and what it is sent with. */
const reportInfoSchema = z.strictObject({
  /** The app's version, as the report gives it. */
  version: z.string().min(1).max(100),
  /** The computer's system, as the report gives it: "Windows 10.0.26300 (x64)". */
  system: z.string().min(1).max(200),
  /** Whether a report can be emailed: once the beta has an address (Q7). */
  mail: z.boolean(),
});

/** See {@link reportInfoSchema}. */
export type ReportInfo = z.infer<typeof reportInfoSchema>;

/** What became of opening a report in the browser or mail app. */
/** `cut`: opened, but the message was shortened to fit the address, so the rest is to be pasted. */
const reportOpenedSchema = z.enum(["opened", "cut", "failed", "unavailable"]);

/** A screenshot of the editor's window (OL-10): shown small to the person, kept in main to save. */
const windowCaptureSchema = z.union([
  z.strictObject({
    status: z.literal("captured"),
    /** A smaller copy, as a JPEG data URL, for the dialog to show. */
    preview: z
      .string()
      .startsWith("data:image/jpeg;base64,")
      .max(4 * 1024 * 1024),
  }),
  z.strictObject({ status: z.literal("failed") }),
]);

/** See {@link windowCaptureSchema}. */
type WindowCapture = z.infer<typeof windowCaptureSchema>;

/** What became of saving the screenshot. */
const captureSavedSchema = z.enum(["saved", "cancelled", "failed", "none"]);

/** IPC channels of the `app` domain (`app:*`). */
export const appChannels = {
  getAppInfo: {
    channel: "app:get-info",
    request: z.tuple([]),
    response: appInfoSchema,
  },
  /** Shows the local crash-reports folder in Explorer or Finder (Help menu, F-SITE-7). */
  openCrashReports: {
    channel: "app:open-crash-reports",
    request: z.tuple([]),
    response: z.null(),
  },
  /**
   * Whether the app closed unexpectedly since the person was last told (#1733), for the window's
   * notice. Only that it happened: nothing of the report. It stays true until the notice shows.
   */
  hasCrashNotice: {
    channel: "app:has-crash-notice",
    request: z.tuple([]),
    response: z.boolean(),
  },
  /** The window's notice after a crash has shown (#1733): the person has been told. */
  markCrashNoticeSeen: {
    channel: "app:mark-crash-notice-seen",
    request: z.tuple([]),
    response: z.null(),
  },
  /**
   * Writes a local crash report of an error in the renderer (R3, F-SITE-7): how it surfaced, the
   * error's name and its stack frames, never its message.
   */
  reportError: {
    channel: "app:report-error",
    request: z.tuple([rendererErrorKindSchema, errorDetailsSchema]),
    response: z.null(),
  },
  /**
   * Logs a failure the renderer handled (R12): where it happened and the error's name and code,
   * never its message (`errorCode`). Both are short plain tokens.
   */
  logFailure: {
    channel: "app:log-failure",
    request: z.tuple([failureContextSchema, failureCodeSchema]),
    response: z.null(),
  },
  /**
   * Shows the renderer's menus in macOS's menu bar (LF-13): on macOS the window has no menus of its
   * own. Elsewhere it does nothing.
   */
  setNativeMenus: {
    channel: "app:set-native-menus",
    request: z.tuple([nativeMenusSchema]),
    response: z.null(),
  },
  /**
   * Opens a guide's page in the default browser (3.17): Google Business Profile or Search
   * Console. `false` when the browser couldn't be opened.
   */
  openGuide: {
    channel: "app:open-guide",
    request: z.tuple([z.enum(GUIDES)]),
    response: z.boolean(),
  },
  /**
   * The packages the app ships and their licences (5.3, C1), from the notices its build wrote
   * beside it, for Help → Open-Source Licences.
   */
  listLicences: {
    channel: "app:list-licences",
    request: z.tuple([]),
    response: licencesResultSchema,
  },
  /**
   * Opens Chromium's own licences, which Electron ships as LICENSES.chromium.html, in the default
   * browser: a fixed file of the app's. `false` when it couldn't be opened.
   */
  openChromiumLicences: {
    channel: "app:open-chromium-licences",
    request: z.tuple([]),
    response: z.boolean(),
  },
  /**
   * Counts what the editor did in the usage summary (5.40, BD-1): a command run, an element added,
   * Site Check run, the quick start's or the tour's end. Names from fixed lists only; kept on this
   * computer, never sent.
   */
  recordUsage: {
    channel: "app:record-usage",
    request: z.tuple([editorUsageSchema]),
    response: z.null(),
  },
  /**
   * The usage summary for Help › Diagnostics… (5.41, BD-2), flattened for the window to put in
   * words; `null` while it hasn't loaded, or couldn't be read.
   */
  getDiagnostics: {
    channel: "app:get-diagnostics",
    request: z.tuple([]),
    response: diagnosticsSchema.nullable(),
  },
  /**
   * Saves one file, the summary and the newest crash reports, where the person chooses (BD-2), for
   * them to attach to a report. Nothing is sent.
   */
  saveDiagnostics: {
    channel: "app:save-diagnostics",
    request: z.tuple([]),
    response: diagnosticsSavedSchema,
  },
  /** Opens the folder that holds the summary and the crash reports; `false` when it couldn't. */
  openDiagnosticsFolder: {
    channel: "app:open-diagnostics-folder",
    request: z.tuple([]),
    response: z.boolean(),
  },
  /** Clears the summary and makes a new install number (BD-2's Clear, BD-5); what it holds then. */
  clearDiagnostics: {
    channel: "app:clear-diagnostics",
    request: z.tuple([]),
    response: diagnosticsSchema.nullable(),
  },
  /** Spell checks text in the site's language (F-ED-19); Windows only, macOS chooses itself. */
  setSpellCheckLanguage: {
    channel: "app:set-spellcheck-language",
    request: z.tuple([languageTagSchema]),
    response: z.null(),
  },
  /** What Report a Problem sends with a report, and where it can (OL-10). */
  getReportInfo: {
    channel: "app:get-report-info",
    request: z.tuple([]),
    response: reportInfoSchema,
  },
  /**
   * Opens a report for the person to send themself (OL-10): a new GitHub issue in their browser,
   * or an email in their mail app, filled in with the message, the version and the system. Main
   * builds the address: the renderer names where, never an address. Nothing is sent from here.
   */
  openReport: {
    channel: "app:open-report",
    request: z.tuple([reportRouteSchema, z.string().max(REPORT_TEXT_MAX)]),
    response: reportOpenedSchema,
  },
  /** Takes a screenshot of the editor's window, only when the person asks (OL-10). */
  captureWindow: {
    channel: "app:capture-window",
    request: z.tuple([]),
    response: windowCaptureSchema,
  },
  /** Saves the screenshot taken, where the person chooses, for them to attach (OL-10). */
  saveWindowCapture: {
    channel: "app:save-window-capture",
    request: z.tuple([]),
    response: captureSavedSchema,
  },
  /** Forgets the screenshot taken: the dialog has closed, or the person removed it. */
  discardWindowCapture: {
    channel: "app:discard-window-capture",
    request: z.tuple([]),
    response: z.null(),
  },
} as const;

/**
 * Messages the main process sends to the renderer (the only direction `invoke` can't cover). Each
 * names its channel and the schema of its arguments, which the preload script checks.
 */
export const appEvents = {
  /**
   * The window is closing: save now. The argument is a request id; the renderer answers with
   * `project:flushed` and that id once everything is saved.
   */
  flushRequest: { channel: "app:flush", args: z.tuple([z.int().positive()]) },
  /**
   * The site is being left (closed, or another opened): draw its home page for its picture in the
   * Recent list (`draw`, #1175), answered with `project:site-picture-drawn` and the request id; or
   * take that drawing away again (`done`), once the picture is taken or given up on.
   */
  sitePicture: {
    channel: "app:site-picture",
    args: z.tuple([z.int().positive(), z.enum(["draw", "done"])]),
  },
  /** An item of macOS's menu bar was chosen: run the renderer's command with this id (LF-13). */
  runCommand: { channel: "app:run-command", args: z.tuple([commandIdSchema]) },
  /**
   * The open site's file was just kept as an older Webforge wrote it, before its format changed
   * (#1525): the renderer offers to save it.
   */
  copyKept: { channel: "app:copy-kept", args: z.tuple([]) },
} as const satisfies Record<string, IpcEvent>;

/** `window.webforge.app`. */
export interface AppApi {
  /** Returns the app name and version. */
  getInfo(): Promise<AppInfo>;
  /** Shows the local crash-reports folder. */
  openCrashReports(): Promise<null>;
  /** Whether the app closed unexpectedly since the person was last told: true until marked. */
  hasCrashNotice(): Promise<boolean>;
  /** Marks the crashes so far as told, once the window's notice has shown. */
  markCrashNoticeSeen(): Promise<null>;
  /** Writes a local crash report of a renderer error: its name and frames only. */
  reportError(kind: RendererErrorKind, error: ErrorDetails): Promise<null>;
  /** Logs a handled failure: where (`clipboard.paste`) and the error's name and code only. */
  logFailure(context: string, code: string): Promise<null>;
  /** Counts what the editor did in the usage summary, on this computer only. */
  recordUsage(usage: EditorUsage): Promise<null>;
  /** The packages the app ships and their licences. */
  listLicences(): Promise<LicencesResult>;
  /** Opens Chromium's licences in the default browser; `false` when it couldn't. */
  openChromiumLicences(): Promise<boolean>;
  /** Opens `guide`'s page in the default browser; `false` when it couldn't. */
  openGuide(guide: Guide): Promise<boolean>;
  /** Spell checks text in `language`, the site's (a language tag such as `en-GB`). */
  setSpellCheckLanguage(language: string): Promise<null>;
  /** The usage summary, flattened for Help › Diagnostics…; `null` while it can't be read. */
  getDiagnostics(): Promise<Diagnostics | null>;
  /** Saves the summary and the newest crash reports as one file, where the person chooses. */
  saveDiagnostics(): Promise<"saved" | "cancelled" | "failed">;
  /** Opens the folder of the summary and the crash reports; `false` when it couldn't. */
  openDiagnosticsFolder(): Promise<boolean>;
  /** Clears the summary, with a new install number; what it holds then. */
  clearDiagnostics(): Promise<Diagnostics | null>;
  /** What Report a Problem sends with a report, and where it can (OL-10). */
  getReportInfo(): Promise<ReportInfo>;
  /** Opens a report of `text` as a new GitHub issue or an email, for the person to send. */
  openReport(
    route: "issue" | "mail",
    text: string,
  ): Promise<"opened" | "cut" | "failed" | "unavailable">;
  /** Takes a screenshot of the editor's window. */
  captureWindow(): Promise<WindowCapture>;
  /** Saves the screenshot taken, where the person chooses. */
  saveWindowCapture(): Promise<"saved" | "cancelled" | "failed" | "none">;
  /** Forgets the screenshot taken. */
  discardWindowCapture(): Promise<null>;
  /** Shows `menus` in macOS's menu bar; nothing elsewhere. */
  setNativeMenus(menus: NativeMenus): Promise<null>;
  /** Runs `run` with a command's id whenever it is chosen in macOS's menu bar. */
  onRunCommand(run: (id: string) => void): () => void;
  /** Calls `kept` each time the open site's file is kept from before an update (#1525). */
  onCopyKept(kept: () => void): () => void;
  /**
   * Runs `save` whenever the window is about to close, and tells the main process once it has
   * finished (or failed), so the window can close. Returns a function that stops listening.
   */
  onFlushRequest(save: () => Promise<void>): () => void;
  /**
   * Runs `draw` when the site is being left, to draw its home page where the window's picture of it
   * is taken (#1175), and tells the main process whether it did; runs `done` once the picture is
   * taken. Returns a function that stops listening.
   */
  onSitePicture(draw: () => Promise<boolean>, done: () => void): () => void;
}
