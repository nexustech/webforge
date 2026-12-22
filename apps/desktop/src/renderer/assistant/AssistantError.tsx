import type { ReactNode } from "react";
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
  return <AssistantAlert>{errorMessage(code, provider)}</AssistantAlert>;
}

/**
 * Something the panel or Settings couldn't do, said where it was asked for, in {@link
 * AssistantError}'s red: Settings' own (#2696), which aren't a reply's codes.
 */
export function AssistantAlert({ children }: { readonly children: ReactNode }) {
  return (
    <p role="alert" className="m-0 text-xs text-destructive-text [overflow-wrap:anywhere]">
      {children}
    </p>
  );
}
