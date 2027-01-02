import {
  DESTINATION_NAME_MAX,
  fileTransferDestinationSchema,
  fileTransferTrustSchema,
  HOST_MAX,
  hostKeySchema,
  ownDrawingsByKeySchema,
  publishCheckSchema,
  publishDestinationSchema,
  SECRET_MAX,
  siteWeightsSchema,
} from "@webforge/model";
import { PUBLISH_ERROR_CODES } from "@webforge/publish/codes";
import { z } from "zod";
import { PUBLISH_FAILURES } from "../export-worker-protocol.js";
import type { DomainApi } from "../ipc-api.js";
import type { IpcEvent } from "../ipc-event.js";
import { refusedFilesSchema } from "../refused-files.js";
import { whatToFixSchema } from "../what-to-fix.js";
import { STALE_REASONS, sessionIdSchema, siteFailure, UNSAVED_REASONS } from "./project.js";
import { buildProgressSchema, reportedWarningsSchema } from "./site.js";

/**
 * Why a connection test failed: the publisher's codes (`PUBLISH_ERROR_CODES`), each worded by the
 * destination form.
 */
export const CONNECTION_FAILURES = PUBLISH_ERROR_CODES;

/** What Test connection found: the folder can be published to, or why not. */
export const connectionResultSchema = z.discriminatedUnion("ok", [
  z.strictObject({ ok: z.literal(true) }),
  z.strictObject({ ok: z.literal(false), code: z.enum(CONNECTION_FAILURES) }),
]);

/** What Test connection found. */
export type ConnectionResult = z.infer<typeof connectionResultSchema>;

/** The key an SFTP host presents, for the person to trust the first time, or why it couldn't be read. */
const hostKeyResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("read"), hostKey: hostKeySchema }),
  z.strictObject({ status: z.literal("failed"), code: z.enum(CONNECTION_FAILURES) }),
]);

/** The key an SFTP host presents. */
export type HostKeyResult = z.infer<typeof hostKeyResultSchema>;

/**
 * A private key the main process holds for the renderer (4.3, review): a random handle, so the
 * key's text never reaches the renderer. Main keeps the key in memory under it until 4.4 moves it
 * to the keychain.
 */
const keyHandleSchema = z.uuid();

/**
 * How a test signs in, as the renderer gives it: the password typed, or an SFTP key's handle and
 * the key's passphrase, if it has one.
 */
const signInRefSchema = z.union([
  z.strictObject({ password: z.string().min(1).max(SECRET_MAX) }),
  z.strictObject({
    keyHandle: keyHandleSchema,
    passphrase: z.string().min(1).max(SECRET_MAX).optional(),
  }),
]);

/** How a test signs in, as the renderer gives it. */
export type SignInRef = z.infer<typeof signInRefSchema>;

/**
 * A private key file the person chose for SFTP (4.3): its name, to show; whether it needs a
 * passphrase; and its handle, the key itself staying in the main process. Or why it can't be
 * used: unreadable, too large to be a key, not a private key, or a key in a format SFTP sign-in
 * can't read (PKCS#8).
 */
const keyFileResultSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("chosen"),
    name: z.string().min(1).max(255),
    encrypted: z.boolean(),
    handle: keyHandleSchema,
  }),
  z.strictObject({ status: z.literal("cancelled") }),
  z.strictObject({
    status: z.literal("failed"),
    reason: z.enum(["unreadable", "too-large", "not-a-key", "unsupported"]),
  }),
]);

/** A private key file the person chose. */
export type KeyFileResult = z.infer<typeof keyFileResultSchema>;

/**
 * How far a publish has come (4.5): its build, then comparing with what
 * the host has (`preparing`), each file sent (`uploading`, which one of how many), Netlify making it
 * live (`finishing`, #3144), and the live site's check (`verifying`).
 */
export const publishProgressSchema = z.discriminatedUnion("stage", [
  buildProgressSchema,
  z.strictObject({
    stage: z.literal("uploading"),
    done: z.int().nonnegative(),
    total: z.int().nonnegative(),
  }),
  z.strictObject({ stage: z.enum(["preparing", "finishing", "verifying"]) }),
]);

/** How far a publish has come. */
export type PublishProgress = z.infer<typeof publishProgressSchema>;

/**
 * Whether a destination's sign-in is saved on this computer (4.4a, security review S2): `saved` for
 * the destination as it is now; `changed` when it was saved for another protocol, host, port, user
 * or host key than the site file now names, so it is given to no one until typed again; `none`.
 */
const signInStateSchema = z.enum(["saved", "changed", "none"]);

/** See {@link signInStateSchema}. */
export type SignInState = z.infer<typeof signInStateSchema>;

/** Why a call about the open site's destinations did nothing. */
const destinationsFailureSchema = siteFailure(
  "read-only",
  // This computer can't keep secrets encrypted (no keychain on some Linux desktops).
  "no-keychain",
  // A key file the main process no longer holds: chosen too long ago.
  "bad-key",
  // The site has as many destinations as it may.
  "full",
  // A new destination the same as one in the list in all but its id (#2522): saved twice, from a
  // second window, say.
  "duplicate",
  "unknown",
);

/** Why a call about the open site's destinations did nothing, for the person to be told. */
export type DestinationsFailure = z.infer<typeof destinationsFailureSchema>["reason"];

/** One destination of the open site, with what this computer keeps for it. */
const listedDestinationSchema = z.strictObject({
  destination: publishDestinationSchema,
  signIn: signInStateSchema,
  /** What this computer trusts about it: kept beside the secret, never in the site file. */
  trust: fileTransferTrustSchema,
  /** The site was last published here (#1744): its Publish is the dialog's primary. */
  lastPublished: z.literal(true).optional(),
});

/** A destination as listed. */
export type ListedDestination = z.infer<typeof listedDestinationSchema>;

const destinationsResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("listed"), destinations: z.array(listedDestinationSchema) }),
  destinationsFailureSchema,
]);

/** See {@link publishChannels}' `destinations`. */
export type DestinationsResult = z.infer<typeof destinationsResultSchema>;

/** A file-transfer destination as the destination form saves it: a new one has no id yet. */
const destinationDraftSchema = z.strictObject({
  id: z.uuid().optional(),
  name: z.string().trim().min(1).max(DESTINATION_NAME_MAX),
  settings: fileTransferDestinationSchema,
});

/**
 * How a saved destination signs in: as typed, or `keep` to keep the sign-in saved for it, which
 * main allows only while the protocol, host, port, user and host key are those it was saved for.
 */
const savedSignInSchema = z.union([signInRefSchema, z.strictObject({ keep: z.literal(true) })]);

/** See {@link savedSignInSchema}. */
export type SavedSignInRef = z.infer<typeof savedSignInSchema>;

export const saveDestinationResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("saved"), destination: publishDestinationSchema }),
  /** `keep` for a destination whose sign-in isn't saved for it as it is now: type it again. */
  z.strictObject({ status: z.literal("sign-in-needed") }),
  destinationsFailureSchema,
]);

/** See {@link publishChannels}' `saveDestination`. */
export type SaveDestinationResult = z.infer<typeof saveDestinationResultSchema>;

const removeDestinationResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("removed") }),
  destinationsFailureSchema,
]);

/** See {@link publishChannels}' `removeDestination`. */
export type RemoveDestinationResult = z.infer<typeof removeDestinationResultSchema>;

const testSavedResultSchema = z.union([connectionResultSchema, destinationsFailureSchema]);

/** One publish, named by the renderer, for its progress and its cancel (#665). */
const operationIdSchema = z.uuid();

/** Why a publish failed: what publishing found, or what kept it from starting. */
export const PUBLISH_FAILURE_REASONS = [
  ...PUBLISH_FAILURES,
  ...STALE_REASONS,
  "no-destination",
  "no-version",
  "unreadable-version",
  ...UNSAVED_REASONS,
  "unknown",
] as const;

/** One of {@link PUBLISH_FAILURE_REASONS}. */
export type PublishFailure = (typeof PUBLISH_FAILURE_REASONS)[number];

/**
 * What became of a publish (4.5, ADR 0018): live at `url` (the live check's result with it, and
 * whether the version it went live with was saved, or a republished one's record of it written:
 * not to a read-only site); refused before anything was built, for `count` *Must fix* findings, or
 * a sign-in not saved for the destination as it is (S2); cancelled, `unsure` when the host couldn't
 * say whether that was in time (#3144); or why it failed, by its code, `unsure` too when Netlify may have
 * made it live all the same (#3178). Cancelled or failed, it's
 * `partWay` when the website may have some of the changes already (#3177).
 * A republish (4.6b) also fails for a version no longer in the site (`no-version`), or one this
 * Webforge can't read (`unreadable-version`). A publish of the site as it is also fails when its
 * latest changes aren't in its file, or the window doesn't say whether they are (#3018).
 */
const publishResultSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("published"),
    url: z.string().max(2048),
    check: publishCheckSchema,
    uploaded: z.int().nonnegative(),
    unchanged: z.int().nonnegative(),
    removed: z.int().nonnegative(),
    /** The files the host refused to remove, if any (#3197). */
    refused: refusedFilesSchema.optional(),
    /** The host's `.htaccess` was put back from the copy kept there (#3249). */
    rulesPutBack: z.literal(true).optional(),
    /** Netlify made the version's earlier deploy live again: nothing was sent (#70). */
    restored: z.literal(true).optional(),
    /** The items the build left out, if any (#2937), for *Your site is live* to name. */
    leftOut: reportedWarningsSchema.optional(),
    /** What a phone downloads for each page (#2286): only for the open site, built for this. */
    sizes: siteWeightsSchema.optional(),
    versionSaved: z.boolean(),
    /**
     * It was cancelled, too late to stop it (#3144): live, and recorded as any other. Not said when
     * nothing on the website changed (#3197).
     */
    tooLate: z.literal(true).optional(),
  }),
  z.strictObject({
    status: z.literal("must-fix"),
    count: z.int().positive(),
    /**
     * What the site's own components drew, as the gate read it (C5, #2163): the window may not have
     * had them all drawn, and Site Check has to show what the gate found.
     */
    drawings: ownDrawingsByKeySchema.optional(),
  }),
  z.strictObject({ status: z.literal("sign-in-needed") }),
  z.strictObject({
    status: z.literal("cancelled"),
    unsure: z.literal(true).optional(),
    partWay: z.literal(true).optional(),
    /** With `partWay`: a saved version has been published, so there's one to go back to. */
    canGoBack: z.literal(true).optional(),
  }),
  z.strictObject({
    status: z.literal("failed"),
    reason: z.enum(PUBLISH_FAILURE_REASONS),
    /** Netlify may have made it live all the same (#3178). */
    unsure: z.literal(true).optional(),
    partWay: z.literal(true).optional(),
    /** With `rules-unfinished`: the host's whole copy has its old name, to be told (#3249). */
    oldCopy: z.literal(true).optional(),
    ...whatToFixSchema.shape,
  }),
]);

/**
 * What became of a publish nobody heard the end of (#3178), sent at `sentAt` to `destination`: `live`
 * now; `replaced`, live and then published over from elsewhere; `not-live`, as Netlify stopped it; or
 * `cut-off`, a web host's, left part-way as the site or Webforge closed (#3233), `earlier` when a
 * version had been published there before. `overtaken`: it isn't what's live, and a later publish
 * there has gone live since, so there's nothing to say, only the versions to list again. One that is
 * live is `live`, whatever was published after it. `republished`: it was a saved version.
 */
const settledPublishSchema = z.strictObject({
  outcome: z.enum(["live", "replaced", "not-live", "cut-off", "overtaken"]),
  destination: publishDestinationSchema,
  sentAt: z.iso.datetime(),
  republished: z.literal(true).optional(),
  earlier: z.literal(true).optional(),
});

/** See {@link settledPublishSchema}. */
export type SettledPublish = z.infer<typeof settledPublishSchema>;

/** What became of a publish. */
export type PublishResult = z.infer<typeof publishResultSchema>;

/**
 * What the open site's own components would draw for a publish now, by `ownDrawingKey` (#2937):
 * without those that couldn't be drawn just then. `unknown` when it was cancelled, the site has
 * closed, or they couldn't be checked.
 */
const publishDrawingsSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("drawn"), drawings: ownDrawingsByKeySchema }),
  z.strictObject({ status: z.literal("unknown") }),
]);

/** See {@link publishChannels}' `drawings`. */
export type PublishDrawings = z.infer<typeof publishDrawingsSchema>;

/** IPC channels of the `publish` domain (`publish:*`). Each one's arguments are checked. */
export const publishChannels = {
  /**
   * Test connection (F-PB-1, B5): signs in to the destination with `signIn` and opens its folder.
   * An FTPS destination on a host without FTPS answers `no-encryption`; an SFTP one whose host key
   * isn't trusted yet, `untrusted-host`. Nothing is uploaded, and the secrets are kept nowhere.
   */
  testConnection: {
    channel: "publish:testConnection",
    request: z.tuple([fileTransferDestinationSchema, signInRefSchema, fileTransferTrustSchema]),
    response: connectionResultSchema,
  },
  /** The key an SFTP host presents, without signing in (ADR 0006 §7). */
  readHostKey: {
    channel: "publish:readHostKey",
    request: z.tuple([
      z.string().min(1).max(HOST_MAX),
      z.number().int().min(1).max(65_535).optional(),
    ]),
    response: hostKeyResultSchema,
  },
  /** Asks for a private key file in the system's dialog and reads it. */
  chooseKeyFile: {
    channel: "publish:chooseKeyFile",
    request: z.tuple([]),
    response: keyFileResultSchema,
  },
  /** The open site's destinations (4.4a), with whether each one's sign-in is saved here. */
  destinations: {
    channel: "publish:destinations",
    request: z.tuple([sessionIdSchema]),
    response: destinationsResultSchema,
  },
  /**
   * Adds a destination to the open site, or changes one: its settings to the site file, its
   * sign-in and trust to this computer's keychain and data (S2), never the site file.
   */
  saveDestination: {
    channel: "publish:saveDestination",
    request: z.tuple([
      sessionIdSchema,
      destinationDraftSchema,
      savedSignInSchema,
      fileTransferTrustSchema,
    ]),
    response: saveDestinationResultSchema,
  },
  /** Removes a destination from the open site, and its sign-in and trust from this computer. */
  removeDestination: {
    channel: "publish:removeDestination",
    request: z.tuple([sessionIdSchema, z.uuid()]),
    response: removeDestinationResultSchema,
  },
  /**
   * Test connection for a saved destination being edited, with the sign-in saved for it: only
   * while `settings` and `trust` are what it was saved for (S2), and `unauthorized` otherwise.
   */
  testSavedDestination: {
    channel: "publish:testSavedDestination",
    request: z.tuple([
      sessionIdSchema,
      z.uuid(),
      fileTransferDestinationSchema,
      fileTransferTrustSchema,
    ]),
    response: testSavedResultSchema,
  },
  /**
   * Publishes the open site to one of its destinations (4.5, ADR 0018): main reads the site from
   * its file as the window has just saved it, gates it, builds and sends it in the export worker,
   * and saves the version it went live with. As `operationId`, for its progress and its cancel;
   * `replaceOtherSite` once the person agreed to replace another site's folder (A8). With
   * `versionId`, it republishes that saved version instead (4.6b, ADR 0018 §3): main reads and
   * gates the version, and records the publish on it rather than saving another.
   */
  publish: {
    channel: "publish:publish",
    request: z.tuple([
      sessionIdSchema,
      z.uuid(),
      operationIdSchema,
      z.strictObject({ replaceOtherSite: z.boolean(), versionId: z.uuid().optional() }),
    ]),
    response: publishResultSchema,
  },
  /**
   * Draws the open site's own components as a publish would, from what the window has just saved,
   * for the Publish dialog to say what will be left out (#2937). Runs only the code its owner
   * trusts. As `operationId`, for `cancel`. It publishes, saves and stops nothing.
   */
  drawings: {
    channel: "publish:drawings",
    request: z.tuple([sessionIdSchema, operationIdSchema]),
    response: publishDrawingsSchema,
  },
  /**
   * Cancels publish `operationId`, the previous site left as it was unless its own answer says it
   * was too late or can't tell (#3144), or a call to `drawings`.
   */
  cancel: {
    channel: "publish:cancel",
    request: z.tuple([operationIdSchema]),
    response: z.null(),
  },
  /**
   * Finds out what became of the open site's publishes nobody heard the end of (#3178), and says each
   * with `settled`. Netlify is asked for up to two minutes, until the site closes,
   * another publish starts or this is called again. `opening`: also those a web host was left part-way
   * by, which is said each time the site is opened until a publish there goes live (#3233).
   */
  settle: {
    channel: "publish:settle",
    request: z.tuple([sessionIdSchema, z.strictObject({ opening: z.boolean() })]),
    response: z.null(),
  },
  /**
   * Opens the address publish `operationId` went live at in the default browser: only an address
   * main published to itself, never one from the window. False if there is none, or it couldn't.
   */
  openLive: {
    channel: "publish:open-live",
    request: z.tuple([operationIdSchema]),
    response: z.boolean(),
  },
} as const;

/** Events main sends the window about publishing. */
export const publishEvents = {
  /** How far publish `operationId` has come. */
  progress: {
    channel: "publish:progress",
    args: z.tuple([operationIdSchema, publishProgressSchema]),
  },
  /** What became of a publish of the site open as `sessionId` nobody heard the end of. */
  settled: {
    channel: "publish:settled",
    args: z.tuple([sessionIdSchema, settledPublishSchema]),
  },
} as const satisfies Record<string, IpcEvent>;

/**
 * `window.webforge.publish`: publishing's calls to the main process (Phase 4). One method for each
 * of its calls (#1987).
 */
export type PublishApi = DomainApi<
  typeof publishChannels,
  {
    /** Calls `listener` with each publish's progress, by its operation. Returns a stop function. */
    readonly onProgress: (
      listener: (operationId: string, progress: PublishProgress) => void,
    ) => () => void;
    /** Calls `listener` with what `settle` finds, by its site's session. Returns a stop function. */
    readonly onSettled: (
      listener: (sessionId: string, settled: SettledPublish) => void,
    ) => () => void;
  }
>;
