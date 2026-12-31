import { toast } from "@webforge/editor-ui";
import { WebforgeError } from "@webforge/errors";
import type { UiStateResult } from "../shared/ipc-contract.js";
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
   * read when the call fails, for a message that depends on how far the work got (Publish, #2077);
   * it mustn't throw, as it's read while the failure is handled.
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
    // said: callMain() says what it was given; without that, each call has its own comment.
    reportFailure(context, error);
    if (failed !== undefined) toast.error(typeof failed === "function" ? failed() : failed);
    return undefined;
  }
}

/** Puts text on the clipboard, through main. */
export type CopyText = (text: string) => Promise<unknown>;

/**
 * Puts text on the clipboard with `copy`, through main, and says `copied`, or `failed` when it
 * couldn't. Resolves to whether it did.
 */
export async function copyThroughMain(
  copy: () => ReturnType<CopyText>,
  { copied, ...options }: CallMainOptions & { readonly copied: string; readonly failed: string },
): Promise<boolean> {
  // said: copyThroughMain() is always given what to say.
  const done = await callMain(() => copy().then(() => true), options);
  if (done !== true) return false;
  toast.success(copied);
  return true;
}

/**
 * Why main answered that it didn't do it: a reason it gives for not remembering the editor's state
 * (`unknown`), or `not-opened` for something {@link openThroughMain} asked it to open.
 */
export type AnsweredFalseCode =
  | Extract<UiStateResult, { readonly status: "failed" }>["reason"]
  | "not-opened";

/**
 * Main answering that it didn't do what it was asked, as a failure for {@link callMain} to handle:
 * logged as `AnsweredFalse` and its {@link AnsweredFalseCode}.
 */
export class AnsweredFalse extends WebforgeError {
  override readonly name = "AnsweredFalse";
  constructor(code: AnsweredFalseCode) {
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
  // said: openThroughMain() is always given what to say.
  const opened = await callMain(async () => {
    if (!(await call())) throw new AnsweredFalse("not-opened");
    return true;
  }, options);
  return opened === true;
}
