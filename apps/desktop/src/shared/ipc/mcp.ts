import { z } from "zod";
import { AI_CLIENT_IDS } from "../ai-clients/index.js";
import type { ApiOf } from "../ipc-api.js";
import { sessionIdSchema, siteFailure } from "./project.js";

/** The longest name the person can give an AI app (the AI contract's limit). */
export const AI_APP_NAME_MAX = 80;

/** A paired AI app, as AI apps lists it. No app has a key (AIA-19). */
const pairedAppSchema = z.strictObject({
  id: z.uuid(),
  name: z.string().min(1).max(AI_APP_NAME_MAX),
  /** Whether it has ever connected: until then, its pairing waits, for as long as it's listed. */
  claimed: z.boolean(),
  /** Whether it has a connection now. */
  connected: z.boolean(),
  /**
   * Whether it works without asking on the site open now (UA-9, #2659): on until the person
   * unticks it. False while it asks, as it does by default, and with no site open.
   */
  unasked: z.boolean(),
  /**
   * It connects directly, and was added with a key before AIA-19 (#2653): its setup still reaches
   * the address without its id, so it shows as *Unlisted AI app* until it's set up with its own
   * address, shown in its row (#2665), or added again.
   */
  addedWithKey: z.boolean(),
  /**
   * Its own address (`/mcp/<id>`), which names its requests (AIA-19), for its row to show and copy
   * (#2665): `null` for Claude Desktop, whose extension holds its address, and while nothing listens.
   */
  address: z.string().nullable(),
});

/** What AI apps says until the person has seen it: its address moved (S27), or its list was lost. */
const noticeSchema = z.enum(["moved", "lost"]);

/** See {@link noticeSchema}. */
export type AiAppsNotice = z.infer<typeof noticeSchema>;

/** AI apps as the window shows them (4.9, ADR 0021). */
const statusSchema = z.strictObject({
  /** Whether *AI apps* is on: off, nothing listens. */
  enabled: z.boolean(),
  /** The address AI apps reach Webforge at, while it listens. */
  address: z.string().nullable(),
  /** The remembered address was taken: every app has to be added again at the new one. */
  moved: z.boolean(),
  /** The paired apps' file is damaged (#3165): `apps` lists none, and each has to be added again. */
  lost: z.boolean(),
  apps: z.array(pairedAppSchema),
  /** Whether a program no listed app's address or extension names has a connection now (AIA-19). */
  unlisted: z.boolean(),
});

/** See {@link mcpChannels}' `status`. */
export type McpStatus = z.infer<typeof statusSchema>;

/**
 * What *Add AI app* came to: the app paired, with its own address, which names its requests
 * (AIA-19); or why not.
 */
const addResultSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("paired"),
    app: pairedAppSchema,
    address: z.string(),
  }),
  z.strictObject({ status: z.enum(["name-empty", "name-taken", "off", "failed"]) }),
]);

/** See {@link mcpChannels}' `add`. */
export type McpAddResult = z.infer<typeof addResultSchema>;

/**
 * What installing a paired app came to (#980): opened in the app, or shown in its folder as
 * nothing opened it (the app isn't installed?); or why not. `unknown`: the app isn't paired any
 * more, or isn't a kind main installs.
 */
const installResultSchema = z.strictObject({
  status: z.enum(["opened", "shown", "off", "unknown", "failed"]),
});

/** See {@link mcpChannels}' `install`. */
export type McpInstallResult = z.infer<typeof installResultSchema>;

/** IPC channels of the `mcp` domain (`mcp:*`). Each one's arguments are checked. */
export const mcpChannels = {
  /** AI apps as they are now: on or off, the address, the paired apps and who's connected. */
  status: {
    channel: "mcp:status",
    request: z.tuple([]),
    response: statusSchema,
  },
  /** Turns *AI apps* on or off at once: listening, or cutting every app off. */
  setEnabled: {
    channel: "mcp:set-enabled",
    request: z.tuple([z.boolean()]),
    response: statusSchema,
  },
  /**
   * Lets paired app `id` work without asking on the site open now (true), or no longer (UA-9): on
   * until it's unticked, kept in Webforge's own data, never with the site. Sent with the opening the
   * window was loaded for, so a tick never lands on another site opened meanwhile (R6). `failed`
   * when that opening isn't the open site's, or it couldn't be saved (`unknown`): nothing changed.
   */
  setUnasked: {
    channel: "mcp:set-unasked",
    request: z.tuple([sessionIdSchema, z.uuid(), z.boolean()]),
    response: z.union([statusSchema, siteFailure("unknown")]),
  },
  /**
   * Pairs an app by the name the person gives it and its kind (`AI_CLIENTS`); only while *AI apps*
   * is on.
   */
  add: {
    channel: "mcp:add",
    request: z.tuple([z.string().max(1_000), z.enum(AI_CLIENT_IDS)]),
    response: addResultSchema,
  },
  /**
   * The person has seen that Webforge's address for AI apps changed (S27), or that the list of them
   * was lost (#3165): stop saying the one named. Only it, so the other is never cleared unseen.
   */
  seen: {
    channel: "mcp:seen",
    request: z.tuple([noticeSchema]),
    response: z.null(),
  },
  /**
   * Installs Webforge's server in a paired app, as its kind does (#980): Claude Desktop's
   * extension written and opened (ADR 0021), VS Code's install link opened (5.13).
   */
  install: {
    channel: "mcp:install",
    request: z.tuple([z.uuid()]),
    response: installResultSchema,
  },
  /** Removes a paired app, cutting it off at once. */
  remove: {
    channel: "mcp:remove",
    request: z.tuple([z.uuid()]),
    response: statusSchema,
  },
} as const;

/** `window.webforge.mcp`: AI apps (4.9, F-AI-1). One method for each of its calls (#1987). */
export type McpApi = ApiOf<typeof mcpChannels>;
