import { toast } from "@webforge/editor-ui";
import { reportFailure } from "./log.js";

/** How a failed call to main is handled: where it was, and what the person is told, if anything. */
export type CallMainOptions = {
  /**
   * Where the call was, as the log names it (`publish.copy`, `site.recent`). The log gets this and
   * the error's name and code, never its message or the call's arguments, which may hold a path
   * or the site's address (R12, standards §4).
   */
  readonly context: string;
  /**
   * What the person is told when it fails: a message from the catalogue (`t(…)`), saying what went
   * wrong and what to do (UI rules §8.1). Give one for a call the person started and is waiting on;
   * leave it out for work in the background or a clean-up, which is only logged.
   */
  readonly failed?: string;
};

/**
 * Runs `call`, a call to main, and handles its failure one way (#1971): logged by `context` and the
 * error's code, and `failed` shown as an error notice when given. Resolves to the call's result,
 * or to `undefined` when it failed, so the caller can tell the two apart. A call that throws before
 * it returns a promise is handled the same way.
 */
export async function callMain<T>(
  call: () => Promise<T>,
  { context, failed }: CallMainOptions,
): Promise<T | undefined> {
  try {
    return await call();
  } catch (error) {
    reportFailure(context, error);
    if (failed !== undefined) toast.error(failed);
    return undefined;
  }
}
