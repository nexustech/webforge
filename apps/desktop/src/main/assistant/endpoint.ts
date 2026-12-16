import type { CredentialStore } from "../credential-store.js";
import { type EndpointResult, type ProviderSettings, providerOf } from "./assistant-providers.js";

/**
 * Where the assistant's model calls go, and with what (ADR 0026 §2): one place for the address,
 * the key, OpenRouter's privacy routing and the model, for 6.9b's loop and 6.9d's drafts (#873).
 * Each provider's part is its entry in `assistant-providers.ts` (#2004).
 */

export {
  type EndpointResult,
  OPENROUTER_BASE_URL,
  OPENROUTER_KEY,
  SERVER_KEY,
} from "./assistant-providers.js";

/** What the endpoint depends on, from the assistant's settings: never a key. */
export type EndpointSettings = {
  readonly provider: ProviderSettings;
  readonly model: { readonly id: string } | null;
  readonly allowRetainingModels: boolean;
};

/**
 * The endpoint for `settings`:
 * - OpenRouter with its key, its title header (`title`, the app's name, which carries no content)
 *   and its privacy routing: `zdr` and `data_collection: "deny"` unless *Allow models that may
 *   keep requests* is on;
 * - a local server with no key;
 * - another server with its key, if it has one, never over plain `http:` to another computer
 *   (#976).
 *
 * `not-signed-in` without OpenRouter's key, `no-model` with no model chosen.
 */
export async function endpointFor(
  settings: EndpointSettings,
  credentials: Pick<CredentialStore, "get">,
  title: string,
): Promise<EndpointResult> {
  if (settings.model === null) return { status: "no-model" };
  return providerOf(settings.provider).endpoint(credentials, {
    model: settings.model.id,
    allowRetaining: settings.allowRetainingModels,
    title,
  });
}
