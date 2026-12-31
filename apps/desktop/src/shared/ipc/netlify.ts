import { DESTINATION_NAME_MAX, SECRET_MAX, siteAddressSchema } from "@webforge/model";
import { z } from "zod";
import type { ApiOf } from "../ipc-api.js";
import { sessionIdSchema } from "./project.js";
import { connectionResultSchema, saveDestinationResultSchema } from "./publish.js";

// Netlify sign-in and sites for publish destinations (4.2, ADR 0006 decision 4): what 4.4b's
// *Add destination › Netlify* asks the main process for. The token stays in main: the renderer
// holds only a sign-in's handle, until the destination is saved with its site (S2, S32).

/** Whether Netlify's own sign-in can be offered: the build has Webforge's OAuth client ID. */
const statusSchema = z.strictObject({ canSignIn: z.boolean() });

/** A sign-in held in the main process, until it's saved for a site or dropped (30 minutes). */
const handleSchema = z.uuid();

/** Why a Netlify call did nothing, for the person to be told. */
const failureSchema = z.strictObject({
  status: z.literal("failed"),
  reason: z.enum([
    // This build has no OAuth client ID: only a pasted token works.
    "not-set-up",
    // Netlify refused the token, or the sign-in was turned down.
    "unauthorized",
    // The sign-in wasn't approved in the browser in time, or Netlify took too long.
    "timeout",
    "cancelled",
    "network",
    // Netlify asked for a longer wait than the call has: too many requests, for a while.
    "rate-limited",
    // A sign-in that has been saved for a site, or dropped: sign in again.
    "signed-out",
    "failed",
  ]),
});

/** Why a Netlify call did nothing. */
export type NetlifyFailure = z.infer<typeof failureSchema>["reason"];

const signInResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("signed-in"), handle: handleSchema }),
  failureSchema,
]);

/** A Netlify site the person can publish to, as the destination form lists it. */
const netlifySiteSchema = z.strictObject({
  /** Netlify's id of the site, which the destination keeps (and its sign-in is tied to, S32). */
  id: z.string().regex(/^[0-9a-f-]{36}$/),
  name: z.string().max(200),
  /** The address Netlify serves it at; none for a site that has never been published. */
  url: siteAddressSchema.optional(),
});

/** A Netlify site. */
export type NetlifySite = z.infer<typeof netlifySiteSchema>;

const sitesResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("listed"), sites: z.array(netlifySiteSchema) }),
  failureSchema,
]);

const createSiteResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("created"), site: netlifySiteSchema }),
  failureSchema,
]);

/** A Netlify destination as the destination form saves it: a new one has no id yet. */
const netlifyDraftSchema = z.strictObject({
  id: z.uuid().optional(),
  name: z.string().trim().min(1).max(DESTINATION_NAME_MAX),
  site: netlifySiteSchema,
});

/**
 * How a saved Netlify destination signs in: a sign-in's `handle`, or `keep` to keep the one saved
 * for it, then saved for the site chosen. Main finds a saved one only while the site file names the
 * site it was saved for (S32): a file edited to name another has none.
 */
const netlifySignInRefSchema = z.union([
  z.strictObject({ handle: handleSchema }),
  z.strictObject({ keep: z.literal(true) }),
]);

/**
 * Whose Netlify account a call reaches: a sign-in's `handle`, or the one saved for the open site's
 * destination `saved` (while the site file names its site, S32).
 */
const accountSchema = z.union([
  z.strictObject({ handle: handleSchema }),
  z.strictObject({ saved: z.uuid() }),
]);

/** See {@link accountSchema}. */
export type NetlifyAccount = z.infer<typeof accountSchema>;

/** A long-running sign-in in the browser, named so it can be cancelled (A14). */
const operationIdSchema = z.uuid();

/**
 * Whether visitors reach the Netlify site, or Netlify's login (site protection, or a private
 * project): what 4.4b's dialog warns of (#723). A check that couldn't be made says nothing.
 */
const accessResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("checked"), protected: z.boolean() }),
  failureSchema,
]);

/** IPC channels of the `netlify` domain (`netlify:*`). Each one's arguments are checked. */
export const netlifyChannels = {
  /** Whether Netlify's own sign-in can be offered, or only a pasted token. */
  status: {
    channel: "netlify:status",
    request: z.tuple([]),
    response: statusSchema,
  },
  /**
   * Signs in in the person's browser (Netlify's OAuth ticket flow): up to 5 minutes for them to
   * approve. `operationId` names it for `cancelSignIn`; the sign-in is held in main under its
   * handle.
   */
  signIn: {
    channel: "netlify:sign-in",
    request: z.tuple([operationIdSchema]),
    response: signInResultSchema,
  },
  /** Stops sign-in `operationId` waiting for the browser; it answers `cancelled`. */
  cancelSignIn: {
    channel: "netlify:cancel-sign-in",
    request: z.tuple([operationIdSchema]),
    response: z.null(),
  },
  /**
   * Holds sign-in `handle` no longer: the destination form calls it as the person cancels or closes
   * it without saving, so its token doesn't wait out its 30 minutes in memory.
   */
  forgetSignIn: {
    channel: "netlify:forget-sign-in",
    request: z.tuple([handleSchema]),
    response: z.null(),
  },
  /** Checks a pasted personal access token with Netlify, and holds it as a sign-in. */
  signInWithToken: {
    channel: "netlify:sign-in-with-token",
    request: z.tuple([z.string().min(1).max(SECRET_MAX)]),
    response: signInResultSchema,
  },
  /** The Netlify sites `account` can publish to. */
  sites: {
    channel: "netlify:sites",
    request: z.tuple([sessionIdSchema, accountSchema]),
    response: sitesResultSchema,
  },
  /** Creates a Netlify site in `account`, named `name` if it's free (else Netlify's own). */
  createSite: {
    channel: "netlify:create-site",
    request: z.tuple([sessionIdSchema, accountSchema, z.string().trim().min(1).max(63).optional()]),
    response: createSiteResultSchema,
  },
  /**
   * Test connection for the open site's saved Netlify destination `id`: its saved sign-in reaches
   * its site. `unauthorized` without one (or for a site file edited to name another), `not-found`
   * when the site is gone.
   */
  testSaved: {
    channel: "netlify:test-saved",
    request: z.tuple([sessionIdSchema, z.uuid()]),
    response: connectionResultSchema,
  },
  /**
   * Whether visitors to Netlify site `siteId` in `account` reach it or Netlify's login (#70, for
   * 4.4b's warning, #723). Main asks the address Netlify's record of the site gives, never one
   * from here, once, within 5 seconds.
   */
  checkAccess: {
    channel: "netlify:check-access",
    request: z.tuple([sessionIdSchema, accountSchema, netlifySiteSchema.shape.id]),
    response: accessResultSchema,
  },
  /**
   * Saves a Netlify destination in the open site's list, with its sign-in for its site in this
   * computer's keychain (S2, S32): a sign-in's handle, which is then held no longer, or `keep`.
   */
  saveDestination: {
    channel: "netlify:save-destination",
    request: z.tuple([sessionIdSchema, netlifyDraftSchema, netlifySignInRefSchema]),
    response: saveDestinationResultSchema,
  },
} as const;

/** `window.webforge.netlify`. One method for each of its calls (#1987). */
export type NetlifyApi = ApiOf<typeof netlifyChannels>;
