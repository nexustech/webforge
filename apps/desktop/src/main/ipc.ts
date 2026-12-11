import { keysOf } from "@webforge/model";
import type { IpcMain, IpcMainInvokeEvent } from "electron";
import type { z } from "zod";
import type { HandlerOf, ImplOf, IpcChannels, IpcEntry } from "../shared/ipc-api.js";
import {
  type IpcName,
  type IpcRequest,
  type IpcResponse,
  ipcContract,
} from "../shared/ipc-contract.js";
import { log, logFailure } from "./log.js";

type IpcHandlerImpl<N extends IpcName> = (
  ...args: IpcRequest<N>
) => IpcResponse<N> | Promise<IpcResponse<N>>;

/**
 * The only message a call that failed in the main process rejects with (R4): never the error's
 * own, which Electron would pass to the renderer and which can hold a path (`EACCES … mkdir
 * '/home/…'`) or other data. The renderer shows its own `t()` message for a failed call.
 */
export const IPC_FAILED = "ipc-failed";

/** The failed answers a contract may have for an unexpected error, most specific first. */
const FAILED_ANSWERS = [{ status: "failed", reason: "unknown" }, { status: "failed" }] as const;

/**
 * Registers the main-process implementation of one IPC contract entry.
 * Requests from frames other than the app's own page are rejected, and both the request arguments
 * and the response are validated against the contract's zod schemas; a refused request rejects
 * with {@link IPC_FAILED} too, its reason only logged. When the implementation
 * throws, or answers outside the contract, only the error's kind is logged, and the renderer gets
 * the contract's failed answer where it has one (`{ status: "failed", reason: "unknown" }`), else
 * a rejection with {@link IPC_FAILED}. An implementation that answers `undefined` answers `null`.
 */
export function registerIpcHandler<N extends IpcName>(
  ipc: Pick<IpcMain, "handle">,
  name: N,
  isTrustedSender: (senderUrl: string) => boolean,
  impl: IpcHandlerImpl<N>,
): void {
  const entry = ipcContract[name];
  handleEntry(ipc, entry, isTrustedSender, (rawArgs) => {
    const request = entry.request.safeParse(rawArgs);
    // TypeScript can't narrow the contract's union of schemas by N. `registerIpcHandler` goes
    // when `project`, the last domain registered by name, is converted (#1987).
    return request.success ? () => impl(...(request.data as IpcRequest<N>)) : undefined;
  });
}

/**
 * Registers main's handler for one contract entry, as {@link registerIpcHandler} describes (#1987).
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
 * out, or a handler of the wrong type, fails to compile.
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
