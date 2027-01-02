import type { AssistantStatus, GitHubSignedInResult } from "../../shared/ipc/assistant.js";
import type { AssistantService } from "../assistant-ipc.js";
import { logFailure } from "../log.js";
import { createOneAtATime } from "../one-at-a-time.js";
import { COPILOT_KEY } from "./assistant-providers.js";
import type { GitHubTokens, GitHubTokensOptions } from "./github-tokens.js";

/**
 * The person's GitHub sign-in, for their Copilot subscription (6.37b, ADR 0030 §4): what the
 * assistant's calls ask of it. Main's start-up loads this and no more (#892): what talks to GitHub
 * (`github-sign-in.ts`) and what keeps the tokens (`github-tokens.ts`) load at their first use, so
 * a cancel, a turn-off and quitting load neither.
 */

export type GitHubAccountOptions = Omit<GitHubTokensOptions, "changes" | "removed"> & {
  /** Whether Copilot is offered (`COPILOT_OFFERED`): until it is, nothing here is asked or read. */
  readonly offered: boolean;
  /**
   * Keeps a key in the keys' turn while `still()` holds, calls `kept` in the same turn, and tells
   * the window (`assistant-keys.ts`).
   */
  readonly keepIf: (
    name: string,
    key: string,
    still: () => Promise<boolean>,
    kept: () => void,
  ) => Promise<GitHubSignedInResult>;
  /**
   * The sign-in has gone, however it went: signed out, turned off, or refused by GitHub for good.
   * Called in the keys' turn, so it isn't waited for.
   */
  readonly signedOut: () => void;
  /** Tells the window the status after a change, and gives it. */
  readonly changed: () => Promise<AssistantStatus>;
};

/** See the top of this file. */
export type GitHubAccount = Pick<
  AssistantService,
  "gitHubCode" | "gitHubSignedIn" | "gitHubSignOut"
> & {
  /** Ends a sign-in under way: a Cancel, a turn-off, or the window's page gone. */
  endGitHubSignIn(): void;
  /** Says a turn-off has deleted the pair, or tried to, in the keys' turn. */
  gitHubPairForgotten(): void;
  /** The token for Copilot's runtime (6.37c), its pair replaced first if it's near its end. */
  freshGitHubToken: GitHubTokens["fresh"];
  /** Why a call with that token was refused, its pair replaced or removed if GitHub says so. */
  gitHubTokenRefused: GitHubTokens["refused"];
};

const NOT_OFFERED = { status: "not-offered" } as const;

/** The person's GitHub sign-in, its tokens kept in `options.credentials`. */
export function createGitHubAccount(options: GitHubAccountOptions): GitHubAccount {
  const signIns = createOneAtATime();
  /** How the last sign-in whose code was shown ends, for `gitHubSignedIn`. */
  let ending: Promise<GitHubSignedInResult> | undefined;
  /** One for all its callers, who share a replacement under way. */
  let tokens: GitHubTokens | undefined;
  /** See `changes` in {@link GitHubTokensOptions}. */
  let changes = 0;
  const pairChanged = () => {
    changes += 1;
  };
  const pairGone = () => {
    pairChanged();
    options.signedOut();
  };

  const keeper = async () => {
    const { createGitHubTokens } = await import("./github-tokens.js");
    tokens ??= createGitHubTokens({
      ...options,
      changes: () => changes,
      removed: options.signedOut,
    });
    return tokens;
  };

  return {
    gitHubCode: async () => {
      if (!options.offered) return NOT_OFFERED;
      const signal = signIns.begin();
      ending = undefined;
      const { askForCode } = await import("./github-sign-in.js");
      const asked = await askForCode(options, signal);
      if (!("shown" in asked)) return asked;
      ending = asked.answered().then(async (outcome) => {
        if (outcome.status !== "signed-in") return outcome;
        const { keptAs } = await import("./github-tokens.js");
        // Ended while the pair was on its way, by a turn-off or a sign-out say: it isn't kept.
        const still = async () => !signal.aborted;
        const kept = await options.keepIf(COPILOT_KEY, keptAs(outcome.pair), still, pairChanged);
        return kept.status === "failed" && signal.aborted ? { status: "cancelled" } : kept;
      });
      // Its failure is for whoever asks how it ended.
      ending.catch(() => undefined);
      return asked.shown;
    },
    gitHubSignedIn: async () => {
      if (!options.offered) return NOT_OFFERED;
      return ending ?? { status: "cancelled" };
    },
    gitHubSignOut: async () => {
      if (!options.offered) return NOT_OFFERED;
      signIns.end();
      ending = undefined;
      try {
        // Counted whether or not it could be deleted: a pair on its way isn't kept after this.
        await options.turn(() => options.credentials.delete(COPILOT_KEY).finally(pairGone));
      } catch (error) {
        logFailure("Webforge could not sign out of GitHub", error);
        return { status: "failed" };
      }
      await options.changed();
      return { status: "signed-out" };
    },
    endGitHubSignIn: signIns.end,
    gitHubPairForgotten: pairGone,
    freshGitHubToken: async () => {
      if (!options.offered) return { status: "not-signed-in" };
      return (await keeper()).fresh();
    },
    gitHubTokenRefused: async (token, failure) => {
      if (!options.offered) return "not-signed-in";
      return (await keeper()).refused(token, failure);
    },
  };
}
