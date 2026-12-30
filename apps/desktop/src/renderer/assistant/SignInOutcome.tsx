import { ErrorText } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { type SignInStatus, signInKey } from "./sign-in-words.js";

/**
 * How a sign-in or a key came out, beside where it was asked for; nothing while there's nothing to
 * say. What went wrong is in the editor's red and read out at once, as every failure in Assistant
 * settings is (#3085); signed in, or cancelled by the person, isn't one.
 */
export function SignInOutcome({
  said,
  failed = t(signInKey("failed")),
}: {
  readonly said: SignInStatus | undefined;
  /** What `failed` says here: signing in didn't work, unless it was something else. */
  readonly failed?: string;
}) {
  if (said === undefined) return null;
  const message = said === "failed" ? failed : t(signInKey(said));
  return said === "signed-in" || said === "cancelled" ? (
    <p role="status" className="m-0 text-xs">
      {message}
    </p>
  ) : (
    <ErrorText role="alert" message={message} />
  );
}
