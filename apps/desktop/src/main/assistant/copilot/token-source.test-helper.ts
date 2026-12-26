import type { TokenSource } from "./token-source.js";

/** A token source that always has a made-up token, good for two hours, and blames no refusal on it. */
export const madeUpTokens: TokenSource = {
  token: async () => ({ status: "ok", token: "made-up-token", secondsLeft: 7_200 }),
  refused: async () => "provider-error",
};
