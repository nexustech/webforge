import { z } from "zod";
import type { FileCredentialStore } from "../credential-store.js";
import type { Turns } from "../in-turn.js";
import { logFailure } from "../log.js";
import { pause } from "../pause.js";
import { COPILOT_KEY } from "./assistant-providers.js";
import { type GitHubPair, type GitHubRequests, parsed, refreshPair } from "./github-sign-in.js";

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

/** How many times the entry is read, a moment apart, while another program holds its file. */
const READ_ATTEMPTS = 5;

/** The entry: a field a newer version adds is no reason to sign in again. */
const pairSchema: z.ZodType<GitHubPair> = z.object({
  accessToken: z.string().min(1),
  accessEnds: z.number(),
  accessLasts: z.number(),
  refreshToken: z.string().min(1),
});

/** A pair as it's kept. */
export const keptAs = (pair: GitHubPair): string => JSON.stringify(pair);

/** The kept pair, with the entry's own text and the count, which tell it from one kept since. */
type Kept = { readonly entry: string; readonly pair: GitHubPair; readonly changes: number };

/** A token to use now, or why there's none. */
type FreshToken =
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
  /**
   * How many times a sign-out, a turn-off or a new sign-in has changed the entry, counted in the
   * keys' turn just after each: it tells an old pair even while the entry can't be read.
   */
  readonly changes: () => number;
};

/** The kept pair's keeper. Made once: its callers share a replacement under way. */
export function createGitHubTokens(options: GitHubTokensOptions): GitHubTokens {
  const { credentials, turn } = options;

  const read = async (): Promise<Kept | "not-signed-in" | "keychain-unavailable"> => {
    // Before the entry: a change while it's read makes this pair an old one.
    const changes = options.changes();
    const entry = await credentials.get(COPILOT_KEY);
    if (entry === null) {
      // Kept but not readable, as in a locked keychain, isn't signed out.
      const kept = await credentials.has(COPILOT_KEY).catch(() => true);
      return kept ? "keychain-unavailable" : "not-signed-in";
    }
    const pair = pairSchema.safeParse(parsed(entry)).data;
    return pair === undefined ? "not-signed-in" : { entry, pair, changes };
  };

  const tokenOf = ({ accessToken, accessEnds }: GitHubPair): FreshToken => ({
    status: "ok",
    token: accessToken,
    secondsLeft: Math.floor((accessEnds - Date.now()) / 1000),
  });

  /**
   * Whether the entry is still `kept`'s, in the keys' turn: `gone` after a sign-out, a turn-off or
   * a new sign-in. One that can't be read is read again: its file may be held for a moment, as by
   * antivirus. Still `unreadable`, it's `kept`'s by the count.
   */
  const stateOf = async (kept: Kept): Promise<"same" | "gone" | "unreadable"> => {
    if (options.changes() !== kept.changes) return "gone";
    for (let attempt = 1; ; attempt++) {
      const entry = await credentials.get(COPILOT_KEY);
      if (entry !== null) return entry === kept.entry ? "same" : "gone";
      if (!(await credentials.has(COPILOT_KEY).catch(() => true))) return "gone";
      if (attempt >= READ_ATTEMPTS) return "unreadable";
      await pause(100 * attempt, new AbortController().signal);
    }
  };

  const remove = () =>
    credentials
      .delete(COPILOT_KEY)
      .catch((error: unknown) =>
        logFailure("Webforge could not delete an ended GitHub sign-in", error),
      );

  /** Replaces `kept` with a new pair from GitHub, and gives the new token once it's kept. */
  const replace = async (kept: Kept): Promise<FreshToken> => {
    const answer = await refreshPair(options, kept.pair.refreshToken);
    const done = await turn(async (): Promise<FreshToken | "gone"> => {
      const state = await stateOf(kept);
      if (state === "gone") return state;
      if (answer.status !== "refreshed") {
        const { status } = answer;
        if (status !== "refused") return { status };
        // Left as it is: the next ask is refused too, and deletes it once it can be read.
        if (state === "unreadable") return { status: "keychain-unavailable" };
        await remove();
        return { status: "not-signed-in" };
      }
      // Kept over one that can't be read too: the old pair ended as GitHub gave this one.
      try {
        await credentials.set(COPILOT_KEY, keptAs(answer.pair));
      } catch (error) {
        // Neither pair is any use now.
        logFailure("Webforge could not keep the GitHub sign-in", error);
        await remove();
        return { status: "keychain-unavailable" };
      }
      return tokenOf(answer.pair);
    });
    // Signed out, or in again, meanwhile: what's kept now answers.
    return done === "gone" ? current() : done;
  };

  /**
   * Whether the token has enough time left. More than it lasts from new means the clock was put
   * back since GitHub gave it, so its end can't be told.
   */
  const lastsEnough = ({ accessEnds, accessLasts }: GitHubPair) => {
    const left = accessEnds - Date.now();
    return left > LEAST_LEFT_MS && left <= accessLasts;
  };

  const current = async (): Promise<FreshToken> => {
    const kept = await read();
    if (typeof kept === "string") return { status: kept };
    return lastsEnough(kept.pair) ? tokenOf(kept.pair) : replace(kept);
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
