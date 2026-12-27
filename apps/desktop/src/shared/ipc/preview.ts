import { z } from "zod";
import type { DomainApi } from "../ipc-api.js";
import type { IpcEvent } from "../ipc-event.js";
import { NAMED_BUILD_FAILURES, whatToFixSchema } from "../what-to-fix.js";
import { DEVICE_SIZE } from "./prefs.js";
import { sessionIdSchema } from "./project.js";
import { buildProgressSchema, operationIdSchema, siteContentSchema } from "./site.js";

/**
 * How long an AI app's openPreview waits for the preview to open (#1255): the Preview command may
 * first ask the person about code to trust (#649), and a large site's first build takes a while.
 */
export const PREVIEW_OPEN_WAIT_MS = 60_000;

/**
 * A page's file in the preview, as the build names it (`index.html`, `services/cakes.html`): never
 * absolute, never a step up, so it only ever names a page of the preview.
 */
export const pagePathSchema = z
  .string()
  .min(6)
  .max(1024)
  .regex(/^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[^\\:?#]+\.html$/);

/** A page's file in the preview, as the build names it. */
export type PreviewPage = z.infer<typeof pagePathSchema>;

/**
 * The preview's address for a phone (F-PV-1): on the computer's local network, or none when the
 * computer isn't on one.
 */
const phoneAddressSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("ready"), url: z.url({ protocol: /^http$/ }).max(2048) }),
  z.strictObject({ status: z.literal("offline") }),
]);

/** The preview's address for a phone. */
export type PhoneAddress = z.infer<typeof phoneAddressSchema>;

/** What a page is saved as (5.22): a picture of all of it, or a PDF. */
const pageFileKindSchema = z.enum(["png", "pdf"]);

/** What a page is saved as. */
export type PageFileKind = z.infer<typeof pageFileKindSchema>;

/** The page to save (5.22): its file, its name for the file's, and the device width it's drawn at. */
const pageToSaveSchema = z.strictObject({
  page: pagePathSchema,
  /** The page's title, which the save dialog offers as the file's name. */
  name: z.string().max(200),
  width: z.number().int().min(DEVICE_SIZE.min).max(DEVICE_SIZE.max),
  kind: pageFileKindSchema,
});

/** Outcome of saving a page as a picture or a PDF (5.22). */
const savePageResultSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("saved"),
    /** The file's name, never its full path. */
    fileName: z.string().min(1),
    /** A picture of a page longer than one can hold: it stops short of the page's end. */
    cut: z.boolean(),
  }),
  z.strictObject({ status: z.literal("canceled") }),
  z.strictObject({
    status: z.literal("failed"),
    /**
     * The page couldn't be built or drawn, by the page, image or item that stopped it where one did
     * (#2859, C5); or the file couldn't be written: no permission there, a full disk, or another reason.
     */
    reason: z.enum([
      "draw",
      "not-allowed",
      "disk-full",
      "write",
      "not-drawn",
      ...NAMED_BUILD_FAILURES,
    ]),
    ...whatToFixSchema.shape,
  }),
]);

/** Outcome of saving a page as a picture or a PDF. */
export type SavePageResult = z.infer<typeof savePageResultSchema>;

/**
 * How far saving a page has come (#2909), from the moment the person has chosen where: getting
 * ready, or waiting for another drawing to end (`starting`), the site's build, then the page being
 * drawn (`drawing`).
 */
const savePageProgressSchema = z.discriminatedUnion("stage", [
  buildProgressSchema,
  z.strictObject({ stage: z.enum(["starting", "drawing"]) }),
]);

/** How far saving a page as a picture or a PDF has come. */
export type SavePageProgress = z.infer<typeof savePageProgressSchema>;

/**
 * Outcome of previewing a version (4.6): opened, or why not, by the page or image that stopped its
 * build where one did (#2882).
 */
const versionPreviewResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("opened") }),
  z.strictObject({
    status: z.literal("failed"),
    reason: z.enum(["not-opened", ...NAMED_BUILD_FAILURES]),
    ...whatToFixSchema.shape,
  }),
]);

/** Outcome of previewing a version. */
export type VersionPreviewResult = z.infer<typeof versionPreviewResultSchema>;

/**
 * IPC channels of the `preview` domain (`preview:*`, 3.2). Each one's arguments are checked; each
 * that sends the site names the opening it is for (`sessionId`, #663), whose Media it builds with.
 */
export const previewChannels = {
  /**
   * Starts the preview of the site, if it isn't running, at `page`, and opens it in the default
   * browser. `failed` when the browser couldn't be opened or the server couldn't start.
   */
  open: {
    channel: "preview:open",
    request: z.tuple([sessionIdSchema, siteContentSchema, pagePathSchema]),
    response: z.enum(["opened", "failed"]),
  },
  /**
   * The address of the page the preview opens next in the browser, for the opening `sessionId` (an
   * AI app's openPreview, #1255): on this computer, with the preview's secret base. `null` if it
   * doesn't open, or not within a while (the person may be asked first about code to trust).
   */
  nextOpened: {
    channel: "preview:next-opened",
    request: z.tuple([sessionIdSchema]),
    response: z
      .url({ protocol: /^http$/ })
      .max(2048)
      .nullable(),
  },
  /**
   * No open follows for `sessionId` after all (#1255): the Preview command didn't run, or the person
   * declined its question about code to trust. Whoever waits for the next address is told `null`.
   */
  cancelNext: {
    channel: "preview:cancel-next",
    request: z.tuple([sessionIdSchema]),
    response: z.null(),
  },
  /**
   * Opens a version's site, read as it was, at `page` in the default browser (Version History's
   * Preview, 4.6): apart from the live preview, which the editor's changes never reach it from.
   */
  openVersion: {
    channel: "preview:version",
    request: z.tuple([sessionIdSchema, siteContentSchema, pagePathSchema]),
    response: versionPreviewResultSchema,
  },
  /** The site changed: the browsers showing the preview get the change. Nothing while it's closed. */
  update: {
    channel: "preview:update",
    request: z.tuple([sessionIdSchema, siteContentSchema]),
    response: z.null(),
  },
  /** The editor shows `page`: the browsers showing the preview go there. */
  show: {
    channel: "preview:show",
    request: z.tuple([pagePathSchema]),
    response: z.null(),
  },
  /**
   * Starts the preview, if it isn't running, and makes it reachable on the local network: its
   * address for a phone, at `page`, to show as a QR code.
   */
  phone: {
    channel: "preview:phone",
    request: z.tuple([sessionIdSchema, siteContentSchema, pagePathSchema]),
    response: phoneAddressSchema,
  },
  /** Stops the preview's listener on the local network; the desktop preview goes on. */
  stopPhone: {
    channel: "preview:stop-phone",
    request: z.tuple([]),
    response: z.null(),
  },
  /**
   * Saves a page of the site as it is now, as Preview builds it, as a picture of all of it or a
   * PDF (5.22): main asks where, draws it and writes the file. Nothing is written when the person
   * cancels the dialog, or the save itself: it's operation `operationId` (A14), which its progress
   * (`savePageProgress`) and its cancel (`cancelSavePage`) name. An id already under way answers
   * `canceled`.
   */
  savePage: {
    channel: "preview:save-page",
    request: z.tuple([sessionIdSchema, siteContentSchema, pageToSaveSchema, operationIdSchema]),
    response: savePageResultSchema,
  },
  /**
   * Cancels saving a page, operation `operationId`, if it is under way (#2909): it ends at once and
   * writes nothing. Once its file is being written it's too late: the file is saved whole.
   */
  cancelSavePage: {
    channel: "preview:cancel-save-page",
    request: z.tuple([operationIdSchema]),
    response: z.null(),
  },
} as const;

/** Messages the main process sends to the renderer in the `preview` domain. */
export const previewEvents = {
  /**
   * The preview's listener on the local network stopped by itself: no phone used it for a while,
   * or the computer left that network (S9). A phone needs a new address now.
   */
  phoneStopped: { channel: "preview:phone-stopped", args: z.tuple([]) },
  /** How far saving a page has come, by its operation: nothing before a file is chosen (#2909). */
  savePageProgress: {
    channel: "preview:save-page-progress",
    args: z.tuple([operationIdSchema, savePageProgressSchema]),
  },
  /**
   * The site is being left (closed, or another opened): give its home page, which main draws off
   * screen for its picture in the Recent list (#1175, #2129). Answered with
   * `preview:site-picture-content` and the request id.
   */
  sitePicture: { channel: "preview:site-picture", args: z.tuple([z.int().positive()]) },
} as const satisfies Record<string, IpcEvent>;

/** The open site's home page to draw off screen for its picture in the Recent list (#2129). */
const sitePictureContentSchema = z.strictObject({
  sessionId: sessionIdSchema,
  content: siteContentSchema,
  page: pagePathSchema,
});
export type SitePictureContent = z.infer<typeof sitePictureContentSchema>;

/**
 * The call `window.webforge.preview`'s hand-written `onSitePicture` makes (#2129): the window's
 * answer to main, never a call of the renderer's own, so it's `internalChannels`' and not a method
 * of the API.
 */
export const previewInternalChannels = {
  /**
   * The renderer's answer to `preview:site-picture`: the home page to draw, with the opening it's
   * of; none when it has nothing to draw.
   */
  sitePictureContent: {
    channel: "preview:site-picture-content",
    request: z.tuple([z.int().positive(), sitePictureContentSchema.nullable()]),
    response: z.null(),
  },
} as const;

/**
 * `window.webforge.preview`: the preview server (3.2, F-PV-1). One method for each of its calls
 * (#1987).
 */
export type PreviewApi = DomainApi<
  typeof previewChannels,
  {
    /**
     * Calls `listener` when the preview on the local network stops by itself, until the returned
     * function is called.
     */
    readonly onPhoneStopped: (listener: () => void) => () => void;
    /** Calls `listener` with each saved page's progress, by its operation. Returns a stop function. */
    readonly onSavePageProgress: (
      listener: (operationId: string, progress: SavePageProgress) => void,
    ) => () => void;
    /**
     * Runs `give` when the site is being left, and sends main the home page it gives, which main
     * draws off screen for the site's picture in the Recent list (#1175, #2129); none when it gives
     * none, or fails. Returns a function that stops listening.
     */
    readonly onSitePicture: (give: () => Promise<SitePictureContent | null>) => () => void;
  }
>;
