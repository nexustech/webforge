import { z } from "zod";
import { AI_CLIENT_IDS } from "../ai-clients/index.js";
import type { ApiOf } from "../ipc-api.js";

/** The longest name the person can give an AI app (the AI contract's limit). */
export const AI_APP_NAME_MAX = 80;

/**
 * How long the person can let an app work without asking (5.35, UA-2), in minutes: until the site
 * closes, or for this long, whichever comes first.
 */
export const UNASKED_MINUTES = [30, 60, 120, 240] as const;

/** How long the question's *Allow, and don't ask again* lets an app work without asking (UA-2). */
export const DEFAULT_UNASKED_MINUTES = 60;

/** A paired AI app, as AI apps lists it. No app has a key (AIA-19). */
const pairedAppSchema = z.strictObject({
  id: z.uuid(),
  name: z.string().min(1).max(AI_APP_NAME_MAX),
  /** Whether it has ever connected: until then, its pairing waits, for as long as it's listed. */
  claimed: z.boolean(),
  /** Whether it has a connection now. */
  connected: z.boolean(),
  /**
   * When it stops working without asking on the site open now (5.35, UA-2), in ms since the epoch;
   * null while it asks, as it does by default.
   */
  unaskedUntil: z.number().int().nonnegative().nullable(),
  /**
   * It connects directly, and was added with a key before AIA-19 (#2653): its setup still reaches
   * the address without its id, so it shows as *Unlisted AI app* until it's added again.
   */
  addedWithKey: z.boolean(),
});

/** AI apps as the window shows them (4.9, ADR 0021). */
const statusSchema = z.strictObject({
  /** Whether *AI apps* is on: off, nothing listens. */
  enabled: z.boolean(),
  /** The address AI apps reach Webforge at, while it listens. */
  address: z.string().nullable(),
  /** The remembered address was taken: every app has to be added again at the new one. */
  moved: z.boolean(),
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
   * Lets paired app `id` work without asking on the site open now for `minutes`, or no longer
   * (null): kept in Webforge until the site closes, never with the site (5.35, UA-2).
   */
  setUnasked: {
    channel: "mcp:set-unasked",
    request: z.tuple([
      z.uuid(),
      z
        .int()
        .min(1)
        .max(Math.max(...UNASKED_MINUTES))
        .nullable(),
    ]),
    response: statusSchema,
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
  /** The person has seen that Webforge's address for AI apps changed (S27): stop saying so. */
  seenMoved: {
    channel: "mcp:seen-moved",
    request: z.tuple([]),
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
