import { z } from "zod";
import type { FileCredentialStore } from "../credential-store.js";
import type { Turns } from "../in-turn.js";
import { logFailure } from "../log.js";
import { COPILOT_KEY } from "./assistant-providers.js";
import { type GitHubPair, type GitHubRequests, refreshPair } from "./github-sign-in.js";

/**
 * The pair of tokens a GitHub sign-in gives (6.37b, ADR 0030 §4), kept as one entry of the
 * encrypted store, and replaced when the one to use nears its end. GitHub ends both tokens of a
 * pair as it gives the next, so a pair is replaced once however many ask, and the new one is kept
 * before it's used.
 */

/**
 * The least time a token given out has left: Copilot's runtime asks for more than an hour, and a
 * token is on its way for a moment.
 */
const LEAST_LEFT_MS = 75 * 60_000;

/** The entry: a field a newer version adds is no reason to sign in again. */
const pairSchema: z.ZodType<GitHubPair> = z.object({
  accessToken: z.string().min(1),
  accessEnds: z.number(),
  refreshToken: z.string().min(1),
});

/** A pair as it's kept. */
export const keptAs = (pair: GitHubPair): string => JSON.stringify(pair);

/** The kept pair, and the entry's own text, which tells it from one kept since. */
type Kept = { readonly entry: string; readonly pair: GitHubPair };

/** A token to use now, or why there's none. */
export type FreshToken =
  | { readonly status: "ok"; readonly token: string; readonly secondsLeft: number }
  | { readonly status: "not-signed-in" | "offline" | "keychain-unavailable" | "failed" };

/** See the top of this file. */
export type GitHubTokens = {
  /** The token to use, with at least 75 minutes left: the pair is replaced first if it has less. */
  fresh(): Promise<FreshToken>;
};

export type GitHubTokensOptions = GitHubRequests & {
  readonly credentials: Pick<FileCredentialStore, "get" | "has" | "set" | "delete">;
  /** The keys' turn (#2702): a pair is kept and deleted in it, and GitHub asked outside it. */
  readonly turn: Turns;
};

/** The kept pair's keeper. Made once: its callers share a replacement under way. */
export function createGitHubTokens(options: GitHubTokensOptions): GitHubTokens {
  const { credentials, turn } = options;

  const read = async (): Promise<Kept | "not-signed-in" | "keychain-unavailable"> => {
    const entry = await credentials.get(COPILOT_KEY);
    if (entry === null) {
      // Kept but not readable, as in a locked keychain, isn't signed out.
      const kept = await credentials.has(COPILOT_KEY).catch(() => true);
      return kept ? "keychain-unavailable" : "not-signed-in";
    }
    const pair = pairIn(entry);
    return pair === undefined ? "not-signed-in" : { entry, pair };
  };

  const tokenOf = ({ accessToken, accessEnds }: GitHubPair): FreshToken => ({
    status: "ok",
    token: accessToken,
    secondsLeft: Math.floor((accessEnds - Date.now()) / 1000),
  });

  /** Does `change` in the turn, if the entry is still `kept`'s: no sign-out, turn-off or new sign-in since. */
  const ifStill = (kept: Kept, change: () => Promise<FreshToken>): Promise<FreshToken | "gone"> =>
    turn(async () =>
      (await credentials.get(COPILOT_KEY)) === kept.entry ? change() : ("gone" as const),
    );

  const remove = () =>
    credentials
      .delete(COPILOT_KEY)
      .catch((error: unknown) =>
        logFailure("Webforge could not delete an ended GitHub sign-in", error),
      );

  /** Replaces `kept` with a new pair from GitHub, and gives the new token once it's kept. */
  const replace = async (kept: Kept): Promise<FreshToken> => {
    const answer = await refreshPair(options, kept.pair.refreshToken);
    const { status } = answer;
    if (status === "offline" || status === "failed") return { status };
    const done = await ifStill(kept, async () => {
      if (answer.status !== "refreshed") {
        await remove();
        return { status: "not-signed-in" };
      }
      try {
        await credentials.set(COPILOT_KEY, keptAs(answer.pair));
      } catch (error) {
        // The old pair ended as GitHub gave this one, which can't be kept: neither is any use.
        logFailure("Webforge could not keep the GitHub sign-in", error);
        await remove();
        return { status: "keychain-unavailable" };
      }
      return tokenOf(answer.pair);
    });
    // Signed out, or in again, meanwhile: what's kept now answers.
    return done === "gone" ? current() : done;
  };

  const current = async (): Promise<FreshToken> => {
    const kept = await read();
    if (typeof kept === "string") return { status: kept };
    return kept.pair.accessEnds - Date.now() > LEAST_LEFT_MS ? tokenOf(kept.pair) : replace(kept);
  };

  /** The reading and any replacing under way: one asked meanwhile gets the same answer. */
  let running: Promise<FreshToken> | null = null;
  return {
    fresh: () => {
      running ??= current().finally(() => {
        running = null;
      });
      return running;
    },
  };
}

/** The pair in the entry's text, if it holds one. */
function pairIn(entry: string): GitHubPair | undefined {
  try {
    return pairSchema.safeParse(JSON.parse(entry)).data;
  } catch {
    return undefined;
  }
}
