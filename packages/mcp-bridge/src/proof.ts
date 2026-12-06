import { createHmac } from "node:crypto";

/** The path a bridge asks the server's proof at, beside the MCP path (ADR 0021). */
export const PROOF_PATH = "/mcp/proof";

/**
 * 256 random bits or more, base64url (ADR 0021): the form of a pairing's key and proof, and of a
 * challenge's nonce. Written once (#1974): the bridge, its config and Webforge's listener check it.
 */
const SECRET_FORM = "[A-Za-z0-9_-]{43,128}";

/** A key, a proof or a challenge's nonce, as {@link SECRET_FORM} has it. */
export const SECRET = new RegExp(`^${SECRET_FORM}$`);

/** A key as `Authorization: Bearer` carries it; the key is its first group. */
export const BEARER = new RegExp(`^Bearer (${SECRET_FORM})$`);

/**
 * The server's answer to a challenge: HMAC-SHA256 of `nonce` under the pairing's `proof`, base64url
 * (ADR 0021). It covers the address too (`host`, `127.0.0.1:<port>`, as the server listens and as
 * the bridge reaches it): a program squatting Webforge's old port can't pass a bridge's challenge
 * on to Webforge at another port and hand its answer back.
 */
export function proofFor(proof: string, host: string, nonce: string): string {
  return createHmac("sha256", proof)
    .update(`webforge-mcp-proof/1\n${host}\n${nonce}`, "utf8")
    .digest("base64url");
}
