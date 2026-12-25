import { runEachAsync, throwAfter } from "@webforge/errors";
import { sameJson } from "@webforge/model";
import type { AssistantApi, AssistantModel, AssistantStatus } from "../../shared/ipc/assistant.js";
import type { AssistantService } from "../assistant-ipc.js";
import { ASSISTANT_KEYS, type FileCredentialStore } from "../credential-store.js";
import { createTurns } from "../in-turn.js";
import { logFailure, logFailures } from "../log.js";
import { OPENROUTER_KEY, PROVIDER_KEYS, providerOf } from "./assistant-providers.js";
import { type AssistantSettings, type KeysForSettings, listFor } from "./assistant-settings.js";
import {
  createGitHubAccount,
  type GitHubAccount,
  type GitHubAccountOptions,
} from "./github-account.js";
import { preselected } from "./models.js";
import { createOneAtATime } from "./one-at-a-time.js";
import type { OpenRouterSignIn } from "./openrouter-sign-in.js";

/**
 * The assistant's keys (#2004): OpenRouter's sign-in, a key typed for a server, and the model
 * list, which a provider gives with its key. Keys are kept only in the credential store (ADR
 * 0026 §2); a key typed in Settings is checked with one request before it's kept.
 *
 * Keeping a key and letting keys go take turns (#2702): a key is kept only for the provider it
 * was given for, and never after the assistant was turned off while it was being checked.
 */

/** What signing in to OpenRouter came to, as the window hears it. */
type SignInResult = Awaited<ReturnType<AssistantApi["signIn"]>>;

export type AssistantKeysOptions = {
  /** Its `has` tells a key that's kept but can't be read, as in a locked keychain, from none. */
  readonly credentials: FileCredentialStore;
  readonly signIn: OpenRouterSignIn;
  /** GitHub's sign-in (6.37b): whether Copilot is offered, and the app's Client ID. */
  readonly gitHub: Pick<GitHubAccountOptions, "offered" | "clientId">;
  /** Electron's `net.fetch`, for the system's proxy. */
  readonly fetchFn: typeof fetch;
  readonly settings: Pick<AssistantSettings, "read" | "preselect">;
  /** Tells the window the status after a change, and gives it. */
  readonly changed: () => Promise<AssistantStatus>;
};

/** The keys and the calls that keep them, with what the settings ask of them. */
export type AssistantKeys = Pick<
  AssistantService,
  | "signIn"
  | "finishSignIn"
  | "cancelSignIn"
  | "gitHubCode"
  | "gitHubSignedIn"
  | "gitHubSignOut"
  | "setKey"
  | "models"
> &
  KeysForSettings & {
    /** Ends a sign-in to GitHub under way: the window's page, which shows its code, has gone. */
    endGitHubSignIn(): void;
    /** The GitHub token to use now (`github-tokens.ts`). */
    freshGitHubToken: GitHubAccount["fresh"];
  };

/** The assistant's keys, kept in `options.credentials`. */
export function createAssistantKeys(options: AssistantKeysOptions): AssistantKeys {
  /**
   * The models last listed for the provider chosen now, for `update({ modelId })` to keep the
   * chosen one's details: let go when the provider changes, never another provider's (#2532).
   */
  let listed: readonly AssistantModel[] = [];
  /** The sign-in under way, whose answer keeps the key: a pasted code's ends it. */
  let signingIn: Promise<SignInResult> | null = null;
  /** OpenRouter's sign-ins, from the moment each is asked for. */
  const signIns = createOneAtATime();
  /** Keeping a key, changing the provider and turning off, one at a time (#2702). */
  const turn = createTurns();
  /**
   * How many times the assistant was turned off: a key asked for before one isn't kept after it,
   * even if it was turned on again meanwhile (#2702).
   */
  let turnedOff = 0;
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

  /**
   * Keeps `key` under `name` in a turn, unless `still()` says what it was asked for has gone (the
   * provider changed, or the assistant was turned off), and tells the window once it's kept.
   */
  const keepIf = async (
    name: string,
    key: string,
    still: () => Promise<boolean>,
  ): Promise<SignInResult> => {
    const status = await turn(async () => {
      if (!(await still())) return "failed";
      return (await keep(name, key)) ? "signed-in" : "keychain-unavailable";
    });
    if (status === "signed-in") await options.changed();
    return { status };
  };

  const gitHub = createGitHubAccount({
    ...options.gitHub,
    fetchFn: options.fetchFn,
    credentials: options.credentials,
    turn,
    keepIf,
    changed: options.changed,
  });

  return {
    listed: () => listed,
    turn,
    forgetKeysOf: async (from, to) => {
      const forAddress = (provider: typeof from) => {
        const { key } = providerOf(provider);
        return key?.forAddress === true ? key.name : undefined;
      };
      // A server's key was given for that server: it never goes to another address. Deleted
      // whether or not it can be read now: a locked keychain's key is read again once it unlocks.
      // A store that can't delete it keeps the provider as it is (#2533).
      const leaving = forAddress(from);
      if (leaving !== undefined) await options.credentials.delete(leaving);
      // One left where the new provider's would be, as after a damaged settings file read as
      // OpenRouter, goes too (#2702). Only one that's kept, readable or not: a store that can't
      // delete doesn't keep a keyless server away, and a file that can't be read holds none to send.
      const arriving = forAddress(to);
      if (
        arriving !== undefined &&
        arriving !== leaving &&
        (await options.credentials.has(arriving).catch(() => false))
      ) {
        await options.credentials.delete(arriving);
      }
    },
    leaving: () => {
      // Another provider's models aren't this one's: none are listed until its list comes.
      listed = [];
    },
    forgetAll: async () => {
      turnedOff += 1;
      signIns.end();
      options.signIn.cancel();
      gitHub.end();
      // One only a newer version knows goes too (#2865). If they can't be listed, those this one
      // knows are tried all the same, and the caller hears that one may be left.
      const unlisted: unknown[] = [];
      const kept = await options.credentials.names(ASSISTANT_KEYS).catch((error: unknown) => {
        unlisted.push(error);
        return [];
      });
      // Every key is tried, whatever the store does with one before it (#2533): the first failure
      // is the caller's, and the rest are logged.
      const errors = await runEachAsync(new Set([...PROVIDER_KEYS, ...kept]), (name) =>
        options.credentials.delete(name),
      );
      errors.push(...unlisted);
      throwAfter(errors, logFailures("Webforge could not delete one of the assistant's keys"));
    },
    signIn: (mode) => {
      const signing = (async (): Promise<SignInResult> => {
        const before = turnedOff;
        const signal = signIns.begin();
        // The one before it ends now, not once this one starts.
        options.signIn.cancel();
        const { provider } = await turn(() => options.settings.read());
        if (!providerOf(provider).signsIn) return { status: "failed" };
        // Cancelled, turned off or asked for again while the settings were read: no browser opens.
        if (signal.aborted) return { status: "cancelled" };
        const outcome = await options.signIn.start(mode);
        if (outcome.status !== "signed-in") return { status: outcome.status };
        // OpenRouter's key isn't for an address: only turning off, meanwhile, keeps it from being kept.
        return keepIf(OPENROUTER_KEY, outcome.key, async () => turnedOff === before);
      })();
      signingIn = signing;
      const ended = () => {
        if (signingIn === signing) signingIn = null;
      };
      // A failure is for the caller, who has `signing` itself.
      signing.then(ended, ended);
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
      signIns.end();
      options.signIn.cancel();
      gitHub.end();
    },
    gitHubCode: gitHub.gitHubCode,
    gitHubSignedIn: gitHub.gitHubSignedIn,
    gitHubSignOut: gitHub.gitHubSignOut,
    endGitHubSignIn: gitHub.end,
    freshGitHubToken: gitHub.fresh,
    setKey: async (key) => {
      // What the key is for, as one turn sees it: no change of provider or turning off half done.
      const asked = await turn(async () => ({
        provider: (await options.settings.read()).provider,
        turnedOff,
      }));
      const provider = providerOf(asked.provider);
      // A local server takes no key.
      if (provider.key === null) return { status: "failed" };
      // A key for a server over plain http that isn't on this computer is never kept (#976).
      if (!provider.keySafe) return { status: "insecure-server" };
      const checked = await checkKey(provider.key.checkUrl, key);
      if (checked !== "ok") return { status: checked };
      // Checked over the network outside the turn, kept in it: only for the provider it was
      // checked with, read again through the settings' own store, so a key typed for one address
      // is never kept under the name another's requests read (#2702).
      return keepIf(
        provider.key.name,
        key,
        async () =>
          turnedOff === asked.turnedOff &&
          sameJson((await options.settings.read()).provider, asked.provider),
      );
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
