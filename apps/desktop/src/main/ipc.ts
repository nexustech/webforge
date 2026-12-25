import { keysOf } from "@webforge/model";
import type { IpcMain, IpcMainInvokeEvent } from "electron";
import type { z } from "zod";
import type { HandlerOf, ImplOf, IpcChannels, IpcEntry } from "../shared/ipc-api.js";
import { firstUse } from "./first-use.js";
import { log, logFailure } from "./log.js";

/**
 * The only message a call that failed in the main process rejects with (R4): never the error's
 * own, which Electron would pass to the renderer and which can hold a path (`EACCES … mkdir
 * '/home/…'`) or other data. The renderer shows its own `t()` message for a failed call.
 */
export const IPC_FAILED = "ipc-failed";

/**
 * The failed answers a contract may have for an unexpected error, most specific first. A handler
 * that throws is a bug a second call would meet too: not worth trying again (the canvas's
 * compile, #2595).
 */
const FAILED_ANSWERS = [
  { status: "failed", reason: "unknown" },
  { status: "failed", retry: false },
  { status: "failed" },
] as const;

/**
 * Registers main's handler for one contract entry, as {@link registerDomain} describes (#1987).
 * A handler for a call that answers `null` may give back nothing: main sends the `null`.
 */
function registerEntry<E extends IpcEntry>(
  ipc: Pick<IpcMain, "handle">,
  entry: E,
  isTrustedSender: (senderUrl: string) => boolean,
  impl: HandlerOf<E>,
): void {
  handleEntry(ipc, entry, isTrustedSender, (rawArgs) => {
    // The schema is named as the type argument: inferred from `entry.request`, it would widen to
    // the entry's constraint, and the arguments to `unknown[]`.
    const request = parsedRequest<E["request"]>(entry.request, rawArgs);
    return request.success ? () => impl(...request.data) : undefined;
  });
}

/**
 * What every call's handler does: the sender checked, the request parsed (`parse`, which gives the
 * call to make, or `undefined` for a request the contract refuses), the answer checked (an
 * `undefined` answer becomes `null`, which no response schema refuses where it takes `undefined`),
 * and a failure logged and answered.
 */
function handleEntry(
  ipc: Pick<IpcMain, "handle">,
  entry: IpcEntry,
  isTrustedSender: (senderUrl: string) => boolean,
  parse: (rawArgs: unknown[]) => (() => unknown) | undefined,
): void {
  ipc.handle(entry.channel, async (event: IpcMainInvokeEvent, ...rawArgs: unknown[]) => {
    // A call from another frame, or one outside the contract, is refused with the same fixed
    // message as any failure: the reason is logged here, never passed on.
    const senderUrl = event.senderFrame?.url ?? "";
    if (!isTrustedSender(senderUrl)) {
      log.error("Webforge refused an IPC call from an untrusted frame", { channel: entry.channel });
      throw new Error(IPC_FAILED);
    }
    const call = parse(rawArgs);
    if (call === undefined) {
      log.error("Webforge refused an invalid IPC request", { channel: entry.channel });
      throw new Error(IPC_FAILED);
    }
    try {
      const answer = await call();
      return entry.response.parse(answer === undefined ? null : answer);
    } catch (error) {
      logFailure("Webforge IPC call failed", error, { channel: entry.channel });
      for (const answer of FAILED_ANSWERS) {
        const failed = entry.response.safeParse(answer);
        if (failed.success) return failed.data;
      }
      throw new Error(IPC_FAILED);
    }
  });
}

/** `rawArgs`, parsed by `schema`, typed by the schema. */
const parsedRequest = <Q extends z.ZodTuple>(schema: Q, rawArgs: unknown[]) =>
  schema.safeParse(rawArgs);

/**
 * Registers a domain's calls (#1987): `impl` has a handler for each of `channels`, so a call left
 * out, or a handler of the wrong type, fails to compile. Requests from frames other than the app's
 * own page are rejected, and both the request arguments and the response are validated against the
 * contract's zod schemas; a refused request rejects with {@link IPC_FAILED} too, its reason only
 * logged. When a handler throws, or answers outside the contract, only the error's kind is logged,
 * and the renderer gets the contract's failed answer where it has one (`{ status: "failed",
 * reason: "unknown" }`), else a rejection with {@link IPC_FAILED}. A handler that answers
 * `undefined` answers `null`.
 */
export function registerDomain<C extends IpcChannels>(
  ipc: Pick<IpcMain, "handle">,
  isTrustedSender: (senderUrl: string) => boolean,
  channels: C,
  // `NoInfer`: `C` comes from `channels` alone. Inferred from the handlers too, TypeScript widened
  // a handler's literal answer (`{ status: "failed" }` to `status: string`), which then didn't match
  // its call's response. A type test in ipc.test.ts fails without it.
  impl: NoInfer<ImplOf<C>>,
): void {
  for (const method of keysOf<keyof C & string>(channels)) {
    registerEntry(ipc, channels[method], isTrustedSender, impl[method]);
  }
}

/** A handler that `load` gives as it's called. */
const loadedHandler =
  <E extends IpcEntry>(load: () => Promise<HandlerOf<E>>): HandlerOf<E> =>
  async (...args) =>
    (await load())(...args);

/**
 * {@link registerDomain}, for handlers main loads at their first call (#2884): `load` gives them,
 * once for them all ({@link firstUse}). A refused call loads nothing. Calls waiting for one load
 * run in the order they came, so a cancel never overtakes what it cancels. A load that fails is
 * logged and answered as a handler that throws is.
 */
export function registerDomainAtFirstUse<C extends IpcChannels>(
  ipc: Pick<IpcMain, "handle">,
  isTrustedSender: (senderUrl: string) => boolean,
  channels: C,
  load: () => Promise<NoInfer<ImplOf<C>>>,
): void {
  const { get } = firstUse(load);
  for (const method of keysOf<keyof C & string>(channels)) {
    registerEntry<C[typeof method]>(
      ipc,
      channels[method],
      isTrustedSender,
      loadedHandler(async () => (await get())[method]),
    );
  }
}
