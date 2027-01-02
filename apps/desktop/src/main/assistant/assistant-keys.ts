import { runEachAsync, throwAfter } from "@webforge/errors";
import { sameJson } from "@webforge/model";
import type { AssistantModel, AssistantStatus, SignInResult } from "../../shared/ipc/assistant.js";
import type { AssistantService } from "../assistant-ipc.js";
import { ASSISTANT_KEYS, type FileCredentialStore } from "../credential-store.js";
import { createTurns } from "../in-turn.js";
import { logFailure, logFailures } from "../log.js";
import { createOneAtATime } from "../one-at-a-time.js";
import {
  COPILOT_KEY,
  OPENROUTER_KEY,
  PROVIDER_KEYS,
  type ProviderOf,
} from "./assistant-providers.js";
import { type AssistantSettings, type KeysForSettings, listFor } from "./assistant-settings.js";
import {
  createGitHubAccount,
  type GitHubAccount,
  type GitHubAccountOptions,
} from "./github-account.js";
import { preselected } from "./models.js";
import type { OpenRouterSignIn } from "./openrouter-sign-in.js";

/**
 * The assistant's keys (#2004): OpenRouter's sign-in, a key typed for a server, and the model
 * list, which a provider gives with its key. Keys are kept only in the credential store (ADR
 * 0026 §2); a key typed in Settings is checked with one request before it's kept.
 *
 * Keeping a key and letting keys go take turns (#2702): a key is kept only for the provider it
 * was given for, and never after the assistant was turned off while it was being checked.
 */

export type AssistantKeysOptions = {
  /** Its `has` tells a key that's kept but can't be read, as in a locked keychain, from none. */
  readonly credentials: FileCredentialStore;
  readonly signIn: OpenRouterSignIn;
  /**
   * GitHub's sign-in (6.37b): whether Copilot is offered, the app's Client ID, and what hears that
   * the sign-in has gone.
   */
  readonly gitHub: Pick<GitHubAccountOptions, "offered" | "clientId" | "signedOut">;
  /** Electron's `net.fetch`, for the system's proxy. */
  readonly fetchFn: typeof fetch;
  readonly settings: Pick<AssistantSettings, "read" | "preselect" | "keyKept">;
  /** The provider a kept setting names, Copilot's where it's offered. */
  readonly providerOf: ProviderOf;
  /** Tells the window the status after a change, and gives it. */
  readonly changed: () => Promise<AssistantStatus>;
};

/** The keys and the calls that keep them, with what the settings ask of them. */
export type AssistantKeys = Pick<
  AssistantService,
  "signIn" | "finishSignIn" | "cancelSignIn" | "setKey" | "models"
> &
  KeysForSettings &
  GitHubAccount & {
    /**
     * Whether a key is still kept under one of `names`, those *Turn off* couldn't delete (#2755).
     * When the store can't be read it can't say, and every delete fails whether or not there was
     * a key: only `chosen` counts then, the key of the provider chosen now, if it has one.
     */
    anyKept(names: readonly string[], chosen: string | undefined): Promise<boolean>;
  };

/** How long the check of a key may take: a server can take the request and never answer. */
const KEY_CHECK_MS = 30_000;

/** Whether `name` is a key only a newer version knows (#2865). */
const isUnknown = (name: string) => !PROVIDER_KEYS.some((known) => known === name);

/** The assistant's keys, kept in `options.credentials`. */
export function createAssistantKeys(options: AssistantKeysOptions): AssistantKeys {
  const { providerOf } = options;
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
  /** The names the last turning off, or Delete Key, couldn't delete (#2755). */
  let undeleted: readonly string[] = [];
  /** Whether it couldn't list the names kept: one only a newer version knows may be left. */
  let unlisted = false;
  /** A key, checked with one request before it's kept: OpenRouter's `/key`, a server's `/models`. */
  const checkKey = async (url: string, key: string) => {
    try {
      const response = await options.fetchFn(url, {
        headers: { authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(KEY_CHECK_MS),
      });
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
   * provider changed, or the assistant was turned off). Once it's kept, calls `kept` in the same
   * turn, then tells the window.
   */
  const keepIf = async (
    name: string,
    key: string,
    still: () => Promise<boolean>,
    kept?: () => void,
  ): Promise<SignInResult> => {
    const status = await turn(async () => {
      if (!(await still())) return "failed";
      if (!(await keep(name, key))) return "keychain-unavailable";
      kept?.();
      await options.settings.keyKept(name);
      return "signed-in";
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

  /**
   * Deletes the keys under `names`, and with `unknownToo` those this version doesn't know. Every
   * key is tried, whatever the store does with one before it (#2533): the first failure is the
   * caller's, and the rest are logged.
   */
  const forget = async (names: readonly string[], unknownToo: boolean): Promise<void> => {
    const listing: unknown[] = [];
    const unknown = !unknownToo
      ? []
      : await options.credentials.names(ASSISTANT_KEYS).then(
          (kept) => kept.filter(isUnknown),
          // Not listed: the caller hears that one may be left, and one already known to be is
          // tried all the same, so its name isn't lost (#2755).
          async (error: unknown) => {
            listing.push(error);
            const file = await options.settings.read().catch(() => undefined);
            return (file?.keysLeft ?? []).filter(isUnknown);
          },
        );
    const left: string[] = [];
    const all = new Set([...names, ...unknown]);
    const errors = await runEachAsync(all, async (name) => {
      try {
        await options.credentials.delete(name);
      } catch (error) {
        left.push(name);
        throw error;
      }
    });
    if (all.has(COPILOT_KEY)) gitHub.gitHubPairForgotten();
    undeleted = left;
    unlisted = listing.length > 0;
    throwAfter(
      [...errors, ...listing],
      logFailures("Webforge could not delete one of the assistant's keys"),
    );
  };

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
      gitHub.endGitHubSignIn();
      // One only a newer version knows goes too (#2865).
      await forget(PROVIDER_KEYS, true);
    },
    forgetLeft: (names) => forget(names, unlisted),
    undeleted: () => undeleted,
    anyKept: async (names, chosen) => {
      for (const name of names) {
        if (await options.credentials.has(name).catch(() => name === chosen)) return true;
      }
      return false;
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
      gitHub.endGitHubSignIn();
    },
    ...gitHub,
    setKey: async (key, keyFor) => {
      // What the key is for, as one turn sees it: no change of provider or turning off half done.
      const asked = await turn(async () => ({
        provider: (await options.settings.read()).provider,
        turnedOff,
      }));
      // The window may not have heard of a change yet: a key goes only to the provider it was typed
      // for (#3135).
      if (!sameJson(asked.provider, keyFor)) return { status: "provider-changed" };
      const provider = providerOf(asked.provider);
      // A local server takes no key, and no one types Copilot's sign-in.
      if (!provider.key?.checkUrl) return { status: "failed" };
      // A key for a server over plain http that isn't on this computer is never kept (#976).
      if (!provider.keySafe) return { status: "insecure-server" };
      const checked = await checkKey(provider.key.checkUrl, key);
      /** Whether another provider was chosen during the check, with the assistant left on. */
      const changed = async () =>
        turnedOff === asked.turnedOff &&
        !sameJson((await options.settings.read()).provider, asked.provider);
      // Said in place of the check's own outcome, which is about a provider no longer chosen.
      if (checked !== "ok") return { status: (await changed()) ? "provider-changed" : checked };
      // Checked over the network outside the turn, kept in it: only for the provider it was
      // checked with, read again through the settings' own store, so a key typed for one address
      // is never kept under the name another's requests read (#2702).
      let hasChanged = false;
      const kept = await keepIf(provider.key.name, key, async () => {
        hasChanged = await changed();
        return turnedOff === asked.turnedOff && !hasChanged;
      });
      return hasChanged ? { status: "provider-changed" } : kept;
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
