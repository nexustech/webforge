import { z } from "zod";
import type { ApiOf } from "../ipc-api.js";
import { sessionIdSchema, siteFailure } from "./project.js";

/**
 * Pieces of the open site's code (#649): Settings' Custom Code parts, Custom Code elements, the
 * allowed addresses, and the source of the site's own components, which is another kind (#2165). As
 * many as a site can hold, each as long as code can be.
 */
const codePiecesSchema = z
  .array(z.strictObject({ kind: z.enum(["site", "component"]), text: z.string().max(1_000_000) }))
  .max(2_000);

/** Why the main process can't answer for the site a call names. */
const trustFailureSchema = siteFailure("unknown");

const untrustedResultSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("checked"),
    /** The positions, among the pieces asked about, of those the owner hasn't written or confirmed. */
    untrusted: z.array(z.int().nonnegative()),
  }),
  trustFailureSchema,
]);

const trustResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("trusted") }),
  trustFailureSchema,
]);

/** IPC channels of the `trust` domain (`trust:*`, #649). Each one's arguments are checked. */
export const trustChannels = {
  /** Which of these pieces of the open site's code its owner hasn't written here or confirmed. */
  untrusted: {
    channel: "trust:untrusted-code",
    request: z.tuple([sessionIdSchema, codePiecesSchema]),
    response: untrustedResultSchema,
  },
  /** Trusts these pieces of the open site's code: the owner wrote them here, or confirmed them. */
  trust: {
    channel: "trust:trust-code",
    request: z.tuple([sessionIdSchema, codePiecesSchema]),
    response: trustResultSchema,
  },
} as const;

/** `window.webforge.trust`: which of the open site's code its owner trusts (#649). One method for each of its calls (#1987). */
export type TrustApi = ApiOf<typeof trustChannels>;
