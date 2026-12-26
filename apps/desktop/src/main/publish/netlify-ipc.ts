import { netlifyChannels } from "../../shared/ipc/netlify.js";
import type { ImplOf } from "../../shared/ipc-api.js";
import type { AppFeature } from "../app-feature.js";
import { firstUse } from "../first-use.js";
import { registerDomain, registerDomainAtFirstUse } from "../ipc.js";

const { status, ...callsAtFirstUse } = netlifyChannels;

/** Every Netlify call but `status`: `netlify-calls.ts` has them. */
export type NetlifyCalls = ImplOf<typeof callsAtFirstUse>;

/** What Netlify's feature is made with. */
export type NetlifyDeps = {
  /** Webforge's Netlify OAuth client ID, or `undefined` until one is registered (a build setting). */
  readonly clientId: string | undefined;
  /** Loads the other calls, with Netlify's client: asked for once, at the first of them (#2884). */
  readonly calls: () => Promise<NetlifyCalls>;
};

/** Whether "Sign in with Netlify" can be offered; otherwise only a pasted token works. */
export const canSignInWith = (clientId: string | undefined): clientId is string =>
  clientId !== undefined && clientId !== "";

/**
 * Netlify's sign-in for publish destinations as a feature (4.2, ADR 0006 decision 4, A12, #2003).
 * The editor asks for `status` as each site opens, so it's answered here, with nothing loaded.
 */
export function netlifyFeature({ clientId, calls }: NetlifyDeps): AppFeature {
  return {
    register(ipc, isTrustedSender) {
      registerDomain(
        ipc,
        isTrustedSender,
        { status },
        { status: () => ({ canSignIn: canSignInWith(clientId) }) },
      );
      registerDomainAtFirstUse(ipc, isTrustedSender, callsAtFirstUse, firstUse(calls));
    },
  };
}
