import type { AssistantErrorCode } from "../../../shared/ipc/assistant.js";
import type { FreshToken, TokenFailure, TokenRefusal } from "../github-tokens.js";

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

/** A failure to get a token, as the assistant says it: 6.37d gives a locked keychain its words. */
export const errorOf = (status: AssistantErrorCode | "keychain-unavailable"): AssistantErrorCode =>
  status === "keychain-unavailable" ? "failed" : status;
