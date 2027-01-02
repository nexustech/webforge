import { randomUUID } from "node:crypto";
import { netlifyClient, PublishError, signInToNetlify } from "@webforge/publish/light";
import { canSignInWith } from "./netlify-ipc.js";

// Netlify sign-in for publish destinations (ADR 0006 decision 4, 4.2): Netlify's OAuth ticket
// flow in the person's own browser, or a pasted personal access token as the fallback. The token
// stays in the main process, held here under a random handle while the person chooses or creates
// the Netlify site, then saved through `PublishSecrets` for that site (S2, S32, S38) by
// `netlify-calls.ts`. It never reaches the renderer or the `.wforge` file, and is never logged.

/** How long a sign-in waits for its site to be chosen before it's dropped. */
const KEEP_MS = 30 * 60_000;

/**
 * How long each call to Netlify may take, its tries and every page of a list included (#3138): as
 * long as the check of an AI key. Without it, one that never answers held the person for minutes.
 * Signing in through the browser isn't one of these: it waits for the person, who has Cancel Sign-In.
 */
const CALL_LIMIT_MS = 30_000;

/** What Netlify sign-in needs from the main process. */
export type NetlifySignInsOptions = {
  /** Opens a URL in the person's browser: `shell.openExternal`. */
  readonly openExternal: (url: string) => Promise<void>;
  /** Webforge's Netlify OAuth client ID, or `undefined` until one is registered (a build setting). */
  readonly clientId: string | undefined;
  /** Netlify's API, another for the E2E tests' stand-in; Netlify's own by default. */
  readonly apiBase?: string | undefined;
  /** Injectable for tests. */
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
  readonly callLimitMs?: number;
};

/** The sign-ins made and not yet saved for a site, by handle. */
export type NetlifySignIns = {
  /** Whether "Sign in with Netlify" can be offered; otherwise only a pasted token works. */
  canSignIn(): boolean;
  /** Signs in in the person's browser; the sign-in's handle. Throws `PublishError`. */
  signIn(signal?: AbortSignal): Promise<string>;
  /** Checks a pasted personal access token with Netlify; its handle. Throws `PublishError`. */
  signInWithToken(token: string, signal?: AbortSignal): Promise<string>;
  /** Netlify's API as the sign-in `handle` reaches it, while it's held. */
  client(handle: string): ReturnType<typeof netlifyClient> | undefined;
  /** Netlify's API as a saved sign-in's `token` reaches it. */
  clientWith(token: string): ReturnType<typeof netlifyClient>;
  /** The token of sign-in `handle`, while it's held: to be saved for a site. */
  token(handle: string): string | undefined;
  /** Holds sign-in `handle` no longer: once it's saved for a site, or the person stops. */
  forget(handle: string): void;
};

/** How Netlify is reached, when not as usual: as {@link NetlifySignInsOptions} says. */
type NetlifyNetwork = {
  readonly apiBase?: string | undefined;
  readonly fetch?: typeof fetch | undefined;
  readonly callLimitMs?: number | undefined;
};

const networkOf = ({ apiBase, fetch }: NetlifyNetwork) => ({
  ...(fetch === undefined ? {} : { fetch }),
  ...(apiBase === undefined ? {} : { apiBase }),
});

/** Netlify's API as `token` reaches it, each call within the limit. */
export const netlifyWith = (token: string, network: NetlifyNetwork) =>
  netlifyClient({
    token,
    timeLimitMs: network.callLimitMs ?? CALL_LIMIT_MS,
    ...networkOf(network),
  });

/** Netlify sign-ins, held in memory until saved for a site or forgotten. */
export function createNetlifySignIns(options: NetlifySignInsOptions): NetlifySignIns {
  const { clientId } = options;
  const now = options.now ?? Date.now;
  const network = networkOf(options);
  const clientWith = (token: string) => netlifyWith(token, options);
  const held = new Map<string, { readonly token: string; readonly at: number }>();
  // Each sign-in past its 30 minutes goes as another is held or read, so a dialog closed without
  // saving (and without `forget`) leaves its token no longer than that.
  const sweep = () => {
    for (const [key, { at }] of held) if (now() - at > KEEP_MS) held.delete(key);
  };
  const tokenOf = (handle: string) => {
    sweep();
    return held.get(handle)?.token;
  };
  const hold = (token: string) => {
    sweep();
    const handle = randomUUID();
    held.set(handle, { token, at: now() });
    return handle;
  };

  return {
    canSignIn: () => canSignInWith(clientId),

    async signIn(signal) {
      if (!canSignInWith(clientId)) {
        throw new PublishError("failed", "Netlify sign-in is not set up in this build");
      }
      const token = await signInToNetlify({
        clientId,
        openUrl: options.openExternal,
        ...network,
        ...(signal === undefined ? {} : { signal }),
      });
      return hold(token);
    },

    async signInWithToken(token, signal) {
      const trimmed = token.trim();
      if (trimmed === "") throw new PublishError("unauthorized", "No token was given");
      await clientWith(trimmed).currentUser(signal);
      return hold(trimmed);
    },

    client(handle) {
      const token = tokenOf(handle);
      return token === undefined ? undefined : clientWith(token);
    },

    clientWith,

    token: tokenOf,

    forget(handle) {
      held.delete(handle);
    },
  };
}
