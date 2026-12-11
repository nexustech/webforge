import {
  editorModeSchema,
  SITE_NAME_MAX,
  type SiteDocumentChange,
  STYLE_BRIEF_MAX,
  siteCheckIgnoredSchema,
  siteDocSchema,
  siteDocumentChangeSchema,
  themeTokensSchema,
} from "@webforge/model";
import { businessDetailsSchema, pageChoicesSchema, TEMPLATE_IDS } from "@webforge/templates";
import { z } from "zod";
import type { IpcEvent } from "../ipc-event.js";

/**
 * Which opening of a site a renderer was loaded for (R6): a new random id each time a site is
 * opened or created. The renderer sends it with every change it saves, so a save that arrives after
 * another site replaced the open one (a hand-off, 1.8) is refused, never written into that site.
 */
export const sessionIdSchema = z.uuid();

/** The site (`.wforge` project) that is open in the main process. */
const projectSummarySchema = z.strictObject({
  /** This opening of the site (see {@link sessionIdSchema}). */
  sessionId: sessionIdSchema,
  /** Site name chosen when it was created. */
  name: z.string().min(1),
  /** File name with extension, e.g. `Rosa's Bakery.wforge`; never the full path. */
  fileName: z.string().min(1),
  formatVersion: z.int().positive(),
  /** The cloud sync client watching the site's folder, for the sync-folder warning (ADR 0003). */
  syncService: z.enum(["onedrive", "dropbox", "icloud", "google-drive"]).nullable(),
});

/** The site (`.wforge` project) that is open in the main process. */
export type ProjectSummary = z.infer<typeof projectSummarySchema>;

/**
 * Why a site could not be created or opened. Mirrors `ProjectFileErrorCode` of
 * `@webforge/storage`, plus `unknown` for anything else (e.g. no permission to write the folder).
 */
const projectFailureReasonSchema = z.enum([
  "not-found",
  "not-a-project",
  "corrupt",
  "unexpected-schema",
  "newer-format",
  /** A site saved by a prerelease before the site format's floor (5.53). */
  "older-format",
  /** A site's ZIP (4.7) larger than a ZIP file holds. */
  "too-large",
  "unknown",
]);

/** Why a site could not be created or opened. */
export type ProjectFailureReason = z.infer<typeof projectFailureReasonSchema>;

/** Outcome of asking the main process to create or open a site. */
export const projectResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("opened"), project: projectSummarySchema }),
  z.strictObject({ status: z.literal("canceled") }),
  z.strictObject({ status: z.literal("failed"), reason: projectFailureReasonSchema }),
]);

/** Outcome of asking the main process to create or open a site. */
export type ProjectResult = z.infer<typeof projectResultSchema>;

/** Outcome of saving a copy of the open site as a ZIP (4.7). */
const saveSiteZipResultSchema = z.discriminatedUnion("status", [
  /** Saved as `fileName`, never the full path. */
  z.strictObject({ status: z.literal("saved"), fileName: z.string().min(1) }),
  z.strictObject({ status: z.literal("canceled") }),
  z.strictObject({
    status: z.literal("failed"),
    /**
     * No site open, one larger than a ZIP file holds, a destination that is the open site's own
     * file, or a write error.
     */
    reason: z.enum(["no-site", "too-large", "own-file", "unknown"]),
  }),
]);

/** Outcome of saving a copy of the open site as a ZIP. */
export type SaveSiteZipResult = z.infer<typeof saveSiteZipResultSchema>;

/**
 * The copy the open site has from before an update (#1525, UC-2): its file as an older Webforge
 * wrote it, kept before this one first wrote it in a newer format. `first` and `last` are the
 * releases before this one that open its formats (the same one when only one does), `null` when
 * none does.
 */
const keptCopySchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("none") }),
  z.strictObject({
    status: z.literal("kept"),
    first: z.string().min(1).nullable(),
    last: z.string().min(1).nullable(),
    keptAt: z.iso.datetime(),
    size: z.int().nonnegative(),
  }),
]);

/** The copy the open site has from before an update, if any. */
export type KeptCopyInfo = z.infer<typeof keptCopySchema>;

/** Outcome of saving the copy from before an update as a site file of its own (#1525). */
const saveKeptCopyResultSchema = z.discriminatedUnion("status", [
  /** Saved as `fileName`, never the full path. */
  z.strictObject({ status: z.literal("saved"), fileName: z.string().min(1) }),
  z.strictObject({ status: z.literal("canceled") }),
  z.strictObject({
    status: z.literal("failed"),
    /** No site open, no copy kept for it, the open site's own file chosen, or a write error. */
    reason: z.enum(["no-site", "no-copy", "open-site", "unknown"]),
  }),
]);

/** Outcome of saving the copy from before an update. */
export type SaveKeptCopyResult = z.infer<typeof saveKeptCopyResultSchema>;

/** Outcome of reading the open site's documents. */
const readSiteResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("ok"), site: siteDocSchema }),
  /** No site is open. */
  z.strictObject({ status: z.literal("none") }),
  /** A new site without documents yet; the editor creates its first pages and commits them. */
  z.strictObject({ status: z.literal("empty") }),
  /** The documents don't make a valid site, or use a newer site format, or one before the floor. */
  z.strictObject({
    status: z.literal("failed"),
    reason: z.enum(["invalid", "newer-format", "older-format"]),
  }),
]);

/** Outcome of reading the open site's documents. */
export type ReadSiteResult = z.infer<typeof readSiteResultSchema>;

/**
 * Why saving changes failed: no site open, another site opened since the renderer loaded
 * (`stale-session`), a read-only site, changes that would break the site, the site's file not
 * kept as an older Webforge wrote it before its format changed (`no-copy`, #1525), or a write
 * error.
 */
export const COMMIT_FAILURES = [
  "no-site",
  "stale-session",
  "read-only",
  "invalid",
  "no-copy",
  "unknown",
] as const;

/** One of {@link COMMIT_FAILURES}. */
export type CommitFailure = (typeof COMMIT_FAILURES)[number];

/** Outcome of saving changes to the open site. */
const commitResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("saved") }),
  z.strictObject({
    status: z.literal("failed"),
    /**
     * No site open, another site opened since the renderer loaded (`stale-session`), a read-only
     * site, changes that would break the site, or a write error.
     */
    reason: z.enum(COMMIT_FAILURES),
  }),
]);

/** Outcome of saving changes to the open site. */
export type CommitResult = z.infer<typeof commitResultSchema>;

/**
 * The open site's editor state that isn't part of the site (1.10): remembered with the site, but
 * never versioned or undone. Design changes the layout; Content edits text and images only (M3).
 * What the person ignored in Site Check (3.6) is remembered the same way.
 */
const siteUiStateSchema = z.strictObject({
  editorMode: editorModeSchema,
  siteCheckIgnored: siteCheckIgnoredSchema.optional(),
  /**
   * When the site last went live (4.5), as the site's file records it: ISO 8601, UTC. Site Check
   * tips when the year it shows is out of date (F-CM-8). Read only; none when it hasn't been.
   */
  lastPublishedAt: z.iso.datetime().optional(),
  /**
   * Whether the site has a Netlify destination (4.2), for Site Settings' *Netlify Forms*, which only
   * a site Netlify serves can use. Read only; Publish keeps it current as destinations change.
   */
  onNetlify: z.boolean().optional(),
});

/** The open site's editor state that isn't part of the site. */
export type SiteUiState = z.infer<typeof siteUiStateSchema>;

/** A change to the editor state: only the parts given are remembered anew. */
const siteUiChangeSchema = siteUiStateSchema
  .pick({ editorMode: true, siteCheckIgnored: true })
  .partial();

/** A change to the open site's editor state. */
export type SiteUiChange = z.infer<typeof siteUiChangeSchema>;

/** Outcome of remembering the editor state with the open site. */
const uiStateResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("saved") }),
  z.strictObject({
    status: z.literal("failed"),
    reason: z.enum(["no-site", "stale-session", "read-only", "unknown"]),
  }),
]);

/** Outcome of remembering the editor state with the open site. */
export type UiStateResult = z.infer<typeof uiStateResultSchema>;

/**
 * A site's id on the start screen's Recent list (#988): 32 hex digits, made by the main process,
 * which alone knows the path it stands for.
 */
export const recentSiteIdSchema = z.string().regex(/^[0-9a-f]{32}$/);

/** A site on the start screen's Recent list (F-SITE-2); its path stays in the main process. */
const recentSiteSchema = z.strictObject({
  id: recentSiteIdSchema,
  name: z.string().min(1),
  fileName: z.string().min(1),
  /** The name of the folder the file is in, never its path. */
  folder: z.string(),
  lastOpened: z.iso.datetime(),
  lastEdited: z.iso.datetime().nullable(),
  /** A JPEG data URL of the canvas when the site was last closed. */
  thumbnail: z
    .string()
    .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/)
    .nullable(),
  /** The file is no longer where it was. */
  missing: z.boolean(),
  /** Kept at the top of the list (2.14b). */
  pinned: z.boolean(),
  /** The site open in the window now (3.18): File › Open Recent shows it off. */
  open: z.boolean(),
});

/** A site on the start screen's Recent list. */
export type RecentSite = z.infer<typeof recentSiteSchema>;

/**
 * The longest paragraph the quick start's *Tell us about your business* takes (QS-7, #873): what
 * the assistant drafts the new site's home and About pages' words from, kept as the site's first
 * style brief (AS-1, 5.54), so the brief's limit.
 */
export const BUSINESS_ABOUT_MAX = STYLE_BRIEF_MAX;

/**
 * What New Site makes (2.14a, F-SITE-1): a site named `name` (the save dialog's file name too), in
 * theme preset `theme`, from `template`, or the Blank site without one. Main checks the preset.
 * With `business`, the person's own (QS-2, 3.11), the template's sample business is replaced by
 * it and the name; *Try an example* sends none, and keeps the example's.
 */
const newSiteRequestSchema = z.strictObject({
  name: z.string().trim().min(1).max(SITE_NAME_MAX),
  theme: z.string().min(1).max(40),
  template: z.enum(TEMPLATE_IDS).optional(),
  business: businessDetailsSchema.optional(),
  /** The quick start's Pages step (QS-3): the template's pages left out, recipe pages added. */
  pages: pageChoicesSchema.optional(),
  /**
   * The whole theme, when the quick start changed the preset's colours (QS-1, 3.11b): used in place
   * of `theme`'s preset, which still names it.
   */
  themeTokens: themeTokensSchema.optional(),
  /**
   * The quick start's *Tell us about your business* (QS-7, #873), while the assistant is on: held in
   * main's memory for the new site's first opening, for the editor to take once with
   * `project:take-about` and draft the pages' words from, and written into the new site as its
   * style brief (AS-1, 5.54), which the person sees and changes in Site Settings.
   */
  about: z.string().trim().min(1).max(BUSINESS_ABOUT_MAX).optional(),
  /** Made from an AI app's brief (4.12a): counted as one in the usage summary (5.40). */
  fromBrief: z.literal(true).optional(),
});

/** See {@link newSiteRequestSchema}. */
export type NewSiteRequest = z.infer<typeof newSiteRequestSchema>;

/**
 * What main tells the window of the `project` domain while a site is made or opened (#1745,
 * #1788). Until `chosen` the window says nothing is opening: the dialog is the person's.
 * - `chosen`: the person has chosen a file in the dialog New Site, Open, Open Site from ZIP or Open
 *   as New Site showed, and the site is being read, made or opened.
 * - `asking`: main asks the person something again (Open Site from ZIP's Save dialog, a damaged
 *   site's backups), so the window hides its notice until the next `chosen`.
 */
export const projectEvents = {
  chosen: { channel: "project:chosen", args: z.tuple([]) },
  asking: { channel: "project:asking", args: z.tuple([]) },
} as const satisfies Record<string, IpcEvent>;

/** One of {@link projectEvents}: all main may tell the window of an open (#1788). */
export type ProjectEvent = (typeof projectEvents)[keyof typeof projectEvents];

/** IPC channels of the `project` domain (`project:*`). */
export const projectChannels = {
  /** Asks where to save a new site (save dialog in main), creates it and makes it current. */
  createProject: {
    channel: "project:create",
    request: z.tuple([newSiteRequestSchema]),
    response: projectResultSchema,
  },
  /** Asks which site to open (open dialog in main) and makes it current. */
  openProject: {
    channel: "project:open",
    request: z.tuple([]),
    response: projectResultSchema,
  },
  /**
   * Saves a copy of the open site as a ZIP (4.7, F-SITE-5): its last changes first, then where
   * the person chooses in a save dialog. `canceled` once another site has opened (#663).
   */
  saveSiteZip: {
    channel: "project:save-zip",
    request: z.tuple([sessionIdSchema]),
    response: saveSiteZipResultSchema,
  },
  /** The copy the site opened as `sessionId` has from before an update (#1525), if any. */
  keptCopy: {
    channel: "project:kept-copy",
    request: z.tuple([sessionIdSchema]),
    response: keptCopySchema,
  },
  /**
   * Saves the copy from before an update as a site file of its own, byte for byte, where the
   * person chooses in a save dialog (#1525): never opened or brought up to date, so the older
   * Webforge opens it. `canceled` once another site has opened.
   */
  saveKeptCopy: {
    channel: "project:save-kept-copy",
    request: z.tuple([sessionIdSchema]),
    response: saveKeptCopyResultSchema,
  },
  /**
   * Asks which site's ZIP to open (open dialog in main), checks it, asks where to save it as a new
   * site (save dialog) and makes that current (4.7).
   */
  openSiteZip: {
    channel: "project:open-zip",
    request: z.tuple([]),
    response: projectResultSchema,
  },
  /**
   * The quick start's *Tell us about your business* for the site opened as the session given, once
   * (QS-7, #873): `null` for any other opening, and after the first call. Main forgets it then.
   */
  takeBusinessAbout: {
    channel: "project:take-about",
    request: z.tuple([sessionIdSchema]),
    response: z.string().max(BUSINESS_ABOUT_MAX).nullable(),
  },
  /**
   * Closes the site opened as the session given (File › Close Site, #1016): its last changes saved
   * and its canvas kept for the Recent list first, as before another site replaces it. Nothing for
   * an opening another has replaced (#663).
   */
  closeProject: {
    channel: "project:close",
    request: z.tuple([sessionIdSchema]),
    response: z.null(),
  },
  /** The site that is open, or `null`. */
  getCurrentProject: {
    channel: "project:get-current",
    request: z.tuple([]),
    response: projectSummarySchema.nullable(),
  },
  /** The open site's documents as one validated `SiteDoc`, migrated to the current format. */
  readSite: {
    channel: "project:read-site",
    request: z.tuple([]),
    response: readSiteResultSchema,
  },
  /**
   * Saves changed documents of the open site in one transaction (autosave). The main process
   * applies them to the site it holds and saves only if the result is a valid site.
   */
  commitSite: {
    channel: "project:commit",
    request: z.tuple([sessionIdSchema, z.array(siteDocumentChangeSchema).max(10_000)]),
    response: commitResultSchema,
  },
  /** The open site's editor state (Design or Content mode), or `null` without an open site. */
  /** The Recent list, most recently opened first. */
  listRecentSites: {
    channel: "project:list-recent",
    request: z.tuple([]),
    response: z.array(recentSiteSchema),
  },
  /** Opens a site from the Recent list by its id; a missing file is taken off the list. */
  openRecentSite: {
    channel: "project:open-recent",
    request: z.tuple([recentSiteIdSchema]),
    response: projectResultSchema,
  },
  /** Pins a site to the top of the Recent list, or unpins it (2.14b). */
  pinRecentSite: {
    channel: "project:pin-recent",
    request: z.tuple([recentSiteIdSchema, z.boolean()]),
    response: z.null(),
  },
  /** Takes a site off the Recent list; its file is untouched. */
  removeRecentSite: {
    channel: "project:remove-recent",
    request: z.tuple([recentSiteIdSchema]),
    response: z.null(),
  },
  /** Takes every site off the Recent list but the pinned ones (3.18, Clear Recent). */
  clearRecentSites: {
    channel: "project:clear-recent",
    request: z.tuple([]),
    response: z.null(),
  },
  getUiState: {
    channel: "project:get-ui-state",
    request: z.tuple([]),
    response: siteUiStateSchema.nullable(),
  },
  /** Remembers the editor state with the open site. */
  setUiState: {
    channel: "project:set-ui-state",
    request: z.tuple([sessionIdSchema, siteUiChangeSchema]),
    response: uiStateResultSchema,
  },
  /** The renderer's answer to `app:flush`: every change is saved, the window may close. */
  projectFlushed: {
    channel: "project:flushed",
    request: z.tuple([z.int().positive()]),
    response: z.null(),
  },
  /** The renderer's answer to `app:site-picture`'s `draw`: whether the home page is drawn (#1175). */
  sitePictureDrawn: {
    channel: "project:site-picture-drawn",
    request: z.tuple([z.int().positive(), z.boolean()]),
    response: z.null(),
  },
} as const;

/** `window.webforge.project`. */
export interface ProjectApi {
  /** Shows a save dialog, then creates the site New Site asked for there and opens it. */
  create(request: NewSiteRequest): Promise<ProjectResult>;
  /** Shows an open dialog, then opens the chosen site. */
  open(): Promise<ProjectResult>;
  /** Saves a copy of the site opened as `sessionId` as a ZIP, where the person chooses (4.7). */
  saveZip(sessionId: string): Promise<SaveSiteZipResult>;
  /** The copy the site opened as `sessionId` has from before an update (#1525), if any. */
  keptCopy(sessionId: string): Promise<KeptCopyInfo>;
  /** Saves that copy as a site file of its own, where the person chooses (#1525). */
  saveKeptCopy(sessionId: string): Promise<SaveKeptCopyResult>;
  /** Opens a site's ZIP the person chooses as a new site, saved where they choose (4.7). */
  openZip(): Promise<ProjectResult>;
  /**
   * Calls `listener` each time the person has chosen a file in `create`'s, `open`'s or
   * `openZip`'s dialog, before the site is made or opened (#1745); returns how to stop.
   */
  onChosen(listener: () => void): () => void;
  /**
   * Calls `listener` each time main asks the person something again before the site is made or
   * opened (#1788): the window hides its notice until the next `onChosen`. Returns how to stop.
   */
  onAsking(listener: () => void): () => void;
  /**
   * The quick start's *Tell us about your business* for the site opened as `sessionId`, once
   * (QS-7): `null` for another opening, or once taken.
   */
  takeBusinessAbout(sessionId: string): Promise<string | null>;
  /** The site that is open, or `null`. */
  getCurrent(): Promise<ProjectSummary | null>;
  /** The open site's documents as one validated site. */
  readSite(): Promise<ReadSiteResult>;
  /**
   * Saves changed documents of the open site, e.g. from `changedDocuments(previous, next)`, if it
   * is still the opening `sessionId` names.
   */
  commit(sessionId: string, changes: readonly SiteDocumentChange[]): Promise<CommitResult>;
  /** The open site's editor state (Design or Content mode), or `null` without an open site. */
  getUiState(): Promise<SiteUiState | null>;
  /** The start screen's Recent list. */
  listRecent(): Promise<RecentSite[]>;
  /** Opens a site from the Recent list. */
  openRecent(id: string): Promise<ProjectResult>;
  /** Pins a site to the top of the Recent list, or unpins it. */
  pinRecent(id: string, pinned: boolean): Promise<null>;
  /** Takes a site off the Recent list. */
  removeRecent(id: string): Promise<null>;
  /** Takes every unpinned site off the Recent list. */
  clearRecent(): Promise<null>;
  /** Closes the site opened as `sessionId`, saved first (File › Close Site, #1016). */
  close(sessionId: string): Promise<null>;
  /** Remembers the editor state with the open site, if it is still the opening `sessionId` names. */
  setUiState(sessionId: string, change: SiteUiChange): Promise<UiStateResult>;
}
