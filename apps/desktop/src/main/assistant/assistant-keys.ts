import { runEachAsync, throwAfter } from "@webforge/errors";
import { sameJson } from "@webforge/model";
import type { AssistantApi, AssistantModel, AssistantStatus } from "../../shared/ipc/assistant.js";
import type { AssistantService } from "../assistant-ipc.js";
import type { CredentialStore } from "../credential-store.js";
import { logFailure, logFailures } from "../log.js";
import { OPENROUTER_KEY, PROVIDER_KEYS, providerOf } from "./assistant-providers.js";
import { type AssistantSettings, type KeysForSettings, listFor } from "./assistant-settings.js";
import { preselected } from "./models.js";
import type { OpenRouterSignIn } from "./openrouter-sign-in.js";

/**
 * The assistant's keys (#2004): OpenRouter's sign-in, a key typed for a server, and the model
 * list, which a provider gives with its key. Keys are kept only in the credential store (ADR
 * 0026 §2); a key typed in Settings is checked with one request before it's kept.
 */

/** What signing in to OpenRouter came to, as the window hears it. */
type SignInResult = Awaited<ReturnType<AssistantApi["signIn"]>>;

export type AssistantKeysOptions = {
  readonly credentials: CredentialStore;
  readonly signIn: OpenRouterSignIn;
  /** Electron's `net.fetch`, for the system's proxy. */
  readonly fetchFn: typeof fetch;
  readonly settings: Pick<AssistantSettings, "read" | "preselect">;
  /** Tells the window the status after a change, and gives it. */
  readonly changed: () => Promise<AssistantStatus>;
};

/** The keys and the calls that keep them, with what the settings ask of them. */
export type AssistantKeys = Pick<
  AssistantService,
  "signIn" | "finishSignIn" | "cancelSignIn" | "setKey" | "models"
> &
  KeysForSettings;

/** The assistant's keys, kept in `options.credentials`. */
export function createAssistantKeys(options: AssistantKeysOptions): AssistantKeys {
  /**
   * The models last listed for the provider chosen now, for `update({ modelId })` to keep the
   * chosen one's details: let go when the provider changes, never another provider's (#2532).
   */
  let listed: readonly AssistantModel[] = [];
  /** The sign-in under way, whose answer keeps the key: a pasted code's ends it. */
  let signingIn: Promise<SignInResult> | null = null;
  /** A key, checked with one request before it's kept: OpenRouter's `/key`, a server's `/models`. */
  const checkKey = async (url: string, key: string) => {
    try {
      const response = await options.fetchFn(url, { headers: { authorization: `Bearer ${key}` } });
      await response.body?.cancel().catch(() => undefined);
      if (response.ok) return "ok";
      return response.status === 401 || response.status === 403 ? "refused" : "failed";
    } catch {
      return "offline";
    }
  };

  /** Keeps `key` under `name`: `keychain-unavailable` where the store won't encrypt it. */
  const keep = async (name: string, key: string) => {
    try {
      await options.credentials.set(name, key);
      return true;
    } catch (error) {
      logFailure("Webforge could not keep the assistant's key", error);
      return false;
    }
  };

  return {
    listed: () => listed,
    forgetKeyOf: async (from) => {
      // A server's key was given for that server: it never goes to another address.
      const { key } = providerOf(from);
      if (key?.forAddress === true) await options.credentials.delete(key.name);
    },
    leaving: () => {
      // Another provider's models aren't this one's: none are listed until its list comes.
      listed = [];
    },
    forgetAll: async () => {
      options.signIn.cancel();
      // Every key is tried, whatever the store does with one before it (#2533): the first failure
      // is the caller's, and the rest are logged.
      const errors = await runEachAsync(PROVIDER_KEYS, (name) => options.credentials.delete(name));
      throwAfter(errors, logFailures("Webforge could not delete one of the assistant's keys"));
    },
    signIn: (mode) => {
      const signing = (async (): Promise<SignInResult> => {
        const outcome = await options.signIn.start(mode);
        if (outcome.status !== "signed-in") return { status: outcome.status };
        if (!(await keep(OPENROUTER_KEY, outcome.key))) return { status: "keychain-unavailable" };
        await options.changed();
        return { status: "signed-in" };
      })();
      signingIn = signing;
      void signing.finally(() => {
        if (signingIn === signing) signingIn = null;
      });
      return signing;
    },
    finishSignIn: async (code) => {
      const signing = signingIn;
      const outcome = await options.signIn.finishWithCode(code);
      // A right code ends the sign-in under way, which keeps the key: answer once it's kept.
      if (outcome.status === "signed-in" && signing !== null) return signing;
      return { status: outcome.status === "signed-in" ? "failed" : outcome.status };
    },
    cancelSignIn: async () => {
      options.signIn.cancel();
    },
    setKey: async (key) => {
      const provider = providerOf((await options.settings.read()).provider);
      // A local server takes no key.
      if (provider.key === null) return { status: "failed" };
      // A key for a server over plain http that isn't on this computer is never kept (#976).
      if (!provider.keySafe) return { status: "insecure-server" };
      const checked = await checkKey(provider.key.checkUrl, key);
      if (checked !== "ok") return { status: checked };
      if (!(await keep(provider.key.name, key))) return { status: "keychain-unavailable" };
      await options.changed();
      return { status: "signed-in" };
    },
    models: async () => {
      const file = await options.settings.read();
      const result = await providerOf(file.provider).models(
        options.fetchFn,
        file.allowRetainingModels,
        options.credentials,
      );
      if (result.status !== "ok") return result;
      // A list is kept only while the settings are still for what it was asked for (#2532). A
      // late answer goes to the caller, whose own key drops it, and is kept nowhere.
      const asked = listFor(file);
      const now = await options.settings.read();
      if (!sameJson(listFor(now), asked)) return result;
      listed = result.models;
      // A first list preselects Webforge's tested default (§2), checked again as it's written.
      const first = preselected(result.models);
      if (
        now.model === null &&
        first !== null &&
        (await options.settings.preselect(first, asked))
      ) {
        await options.changed();
      }
      return result;
    },
  };
}
