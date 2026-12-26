import type { SessionEvent } from "@microsoft/copilot-sdk";
import type { AssistantErrorCode } from "../../../shared/ipc/assistant.js";
import { log } from "../../log.js";
import type { TokenFailure } from "../github-tokens.js";

/**
 * What went wrong with Copilot, as one of the assistant's errors (6.37c). It goes by an error's
 * status, never its type (a 403 has a 401's) nor its message, which may hold what the runtime last
 * wrote: a log gets a code of ours. 6.37d gives a start that failed, something that isn't ours, the
 * plan's limit and an account without Copilot words of their own.
 */

type SessionError = Extract<SessionEvent, { type: "session.error" }>["data"];

/** The assistant's error, or `ask` for one that may be the token's: GitHub says (`refused`). */
export type Failure = AssistantErrorCode | { readonly ask: TokenFailure };

/** What a session's error comes to; `model-call-cap` is a reply's end, not a failure. */
export function failureOf(
  error: Pick<SessionError, "errorType" | "statusCode">,
): Failure | "model-call-cap" {
  if (error.errorType === "max_tool_turns") return "model-call-cap";
  // The person's own limit at GitHub: nothing of ours to log.
  if (error.statusCode === 402 || error.errorType === "quota") return "no-credit";
  switch (error.statusCode) {
    case 404:
      return "model-unavailable";
    case 401:
      return { ask: "unauthorized" };
    case 403:
      // An account without Copilot, or a policy: the sign-in stays as it is.
      return logged("provider-error", "copilot-refused");
    case 429:
      return "rate-limited";
    // Not an answer of the model's service: the network, or the token at the start.
    case undefined:
      return { ask: "other" };
    default:
      return logged("provider-error", "copilot-other");
  }
}

/** Whether a model call's `errorCode` says the person's Copilot no longer has the model. */
export const modelGone = (errorCode: string | undefined): boolean =>
  errorCode === "model_not_supported" || errorCode === "model_not_found";

/** The runtime ended, or never answered: nothing says which. */
export const exited = () => logged("failed", "copilot-exit");

/** GitHub took no session with a token it had given: it's asked about the token. */
export const notOpened = (): Failure => logged({ ask: "other" }, "copilot-session");

/** Something of the runtime's own was in the conversation: `what`, never what it says. */
export const notOurs = (what: "list" | "text" | "call") =>
  logged("provider-error", "copilot-not-ours", { what });

function logged<F extends Failure>(failure: F, code: string, more: object = {}): F {
  log.error("Webforge could not finish asking Copilot", { code, ...more });
  return failure;
}
