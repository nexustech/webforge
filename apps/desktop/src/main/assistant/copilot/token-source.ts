import type { AssistantErrorCode } from "../../../shared/ipc/assistant.js";
import type { FreshToken, GitHubTokens, TokenFailure, TokenRefusal } from "../github-tokens.js";

/**
 * Where Copilot's code gets the person's GitHub token, and only here (6.37c): the assistant's
 * consent is read before the token is, so no list, reply or draft reaches GitHub without it.
 */
export type TokenSource = {
  /** A token to use now, or why there's none. */
  readonly token: () => Promise<FreshToken | { readonly status: "consent-needed" }>;
  /** Why a call with `token` failed, and what to tell the person (`github-tokens.ts`). */
  readonly refused: (
    token: string,
    failure: TokenFailure,
  ) => Promise<TokenRefusal | "consent-needed">;
};

/**
 * `account`'s tokens, for Copilot's code: a model list, a reply, a draft and the runtime's own ask
 * part way through. The consent is read before the token is asked for and again after, as a
 * turn-off may have come while GitHub answered and the store not let the pair go.
 */
export function consentedTokens(
  consented: () => Promise<boolean>,
  account: Pick<GitHubTokens, "fresh" | "refused">,
): TokenSource {
  const refusal = { status: "consent-needed" } as const;
  return {
    token: async () => {
      if (!(await consented())) return refusal;
      const fresh = await account.fresh();
      return (await consented()) ? fresh : refusal;
    },
    refused: async (token, failure) =>
      (await consented()) ? account.refused(token, failure) : refusal.status,
  };
}

/** A failure to get a token, as the assistant says it: 6.37d gives a locked keychain its words. */
export const errorOf = (status: AssistantErrorCode | "keychain-unavailable"): AssistantErrorCode =>
  status === "keychain-unavailable" ? "failed" : status;
