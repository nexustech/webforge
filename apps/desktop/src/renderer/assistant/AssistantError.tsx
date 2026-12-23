import { ErrorText } from "@webforge/editor-ui";
import type { AssistantStatus } from "../../shared/ipc/assistant.js";
import { errorMessage } from "./error-actions.js";

/** Props of {@link AssistantError}. */
type AssistantErrorProps = {
  /** An `AssistantErrorCode`, or one from a newer main, which reads as `failed`. */
  readonly code: string | undefined;
  /** Where requests go, for the wording: OpenRouter's, or a server's by its address. */
  readonly provider?: AssistantStatus["provider"] | undefined;
};

/**
 * Why a message wasn't sent, or a reply or the model list failed, as the panel and Settings show
 * it: in the panel's red, a server's long name wrapped inside the panel (#2652).
 */
export function AssistantError({ code, provider }: AssistantErrorProps) {
  return (
    <ErrorText
      role="alert"
      message={errorMessage(code, provider)}
      className="[overflow-wrap:anywhere]"
    />
  );
}
