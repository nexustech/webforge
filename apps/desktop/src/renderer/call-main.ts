import { toast } from "@webforge/editor-ui";
import { WebforgeError } from "@webforge/errors";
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
   * leave it out for work in the background or a clean-up, which is only logged. A function is
   * read when the call fails, for a message that depends on how far the work got (Publish, #2077).
   */
  readonly failed?: string | (() => string);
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
    if (failed !== undefined) toast.error(typeof failed === "function" ? failed() : failed);
    return undefined;
  }
}

/**
 * Main answering that it didn't do what it was asked, as a failure for {@link callMain} to handle:
 * logged as `AnsweredFalse` and its code, the reason main gave (`read-only`) or `not-opened`.
 */
export class AnsweredFalse extends WebforgeError {
  override readonly name = "AnsweredFalse";
  constructor(code: string) {
    super(code, "Main answered that it didn't do it");
  }
}

/**
 * Opens something through main (a help page, a guide, a licence file) with `call`, which answers
 * whether it opened, and says `failed` when it didn't, whether it answered `false` or failed
 * (#2077). One path: a `false` fails the call, logged by `context` as `AnsweredFalse not-opened`. Resolves
 * to whether it opened.
 */
export async function openThroughMain(
  call: () => Promise<boolean>,
  options: CallMainOptions & { readonly failed: string },
): Promise<boolean> {
  const opened = await callMain(async () => {
    if (!(await call())) throw new AnsweredFalse("not-opened");
    return true;
  }, options);
  return opened === true;
}
