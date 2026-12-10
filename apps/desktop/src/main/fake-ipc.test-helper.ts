import type { IpcMain, IpcMainInvokeEvent } from "electron";
import type { z } from "zod";
import { isAppUrl } from "./security.js";

/**
 * The app's own page in main's tests: a call from it is trusted (#1981). Any other address is
 * another frame's, which main's handlers refuse.
 */
export const TEST_APP_URL = "file:///app/index.html";

/**
 * The trusted-sender check main's handlers take, as the app builds it: main's own `isAppUrl`
 * against {@link TEST_APP_URL}, never an origin test of the tests' own (#1981).
 */
export const trustedSender = (senderUrl: string): boolean => isAppUrl(senderUrl, TEST_APP_URL);

/**
 * One entry of the IPC contract, as `ipcContract` has them: its channel and its request's and
 * response's schemas. A test names the call by the entry itself, never by its channel's string,
 * so #1987, which makes each call one definition, changes only where the entry comes from.
 */
export type ContractEntry = {
  readonly channel: string;
  readonly request: z.ZodType<readonly unknown[]>;
  readonly response: z.ZodType;
};

type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown;

/** The arguments `entry`'s request takes, as the renderer sends them. */
type RequestOf<E extends ContractEntry> =
  z.input<E["request"]> extends infer A extends readonly unknown[] ? A : never;

/** A call from `senderUrl`'s frame, as Electron hands one to a handler. */
const eventFrom = (senderUrl: string) =>
  ({ senderFrame: { url: senderUrl } }) as IpcMainInvokeEvent;

/**
 * A fake of Electron's `ipcMain` for main's tests (#1981): `ipc` is what main's `register…`
 * functions are given, and they register through main's real `registerIpcHandler`, so a call made
 * here is checked as the app checks it: who sent it, and its request against the contract.
 * `appUrl` is the app's page, which `invoke` and `invokeRaw` call from: `TEST_APP_URL`, which
 * `trustedSender` trusts, unless a test starts the whole app, which trusts a page of its own
 * (`startApp` trusts `webforge-app://editor/index.html`). A test on another page registers with
 * the fake's own `trustedSender`, which trusts the page it calls from, so the two can't differ:
 * one that called from a page and trusted another would see its calls meant to succeed refused,
 * but a test of refusals alone would still pass.
 */
export function fakeIpc(appUrl = TEST_APP_URL) {
  const handlers = new Map<string, Handler>();
  const ipc: Pick<IpcMain, "handle"> = {
    handle(channel: string, handler: Handler) {
      // As Electron's own: a channel is handled once.
      if (handlers.has(channel)) {
        throw new Error(`Attempted to register a second handler for '${channel}'`);
      }
      handlers.set(channel, handler);
    },
  };
  const handlerOf = (entry: ContractEntry): Handler => {
    const handler = handlers.get(entry.channel);
    if (handler === undefined) throw new Error(`No handler for ${entry.channel}`);
    return handler;
  };
  return {
    ipc,
    /** Main's own check of the app's page, against the page this fake calls from. */
    trustedSender: (senderUrl: string): boolean => isAppUrl(senderUrl, appUrl),
    /** Calls `entry` from the app's page, with a request as the contract types it. */
    async invoke<E extends ContractEntry>(
      entry: E,
      ...args: RequestOf<E>
    ): Promise<z.output<E["response"]>> {
      return (await handlerOf(entry)(eventFrom(appUrl), ...args)) as z.output<E["response"]>;
    },
    /**
     * Calls `entry` from the app's page with any arguments: for the tests that show a request
     * outside the contract refused.
     */
    async invokeRaw(entry: ContractEntry, ...args: unknown[]): Promise<unknown> {
      return handlerOf(entry)(eventFrom(appUrl), ...args);
    },
    /**
     * Calls `entry` from the frame at `senderUrl`, with any arguments: for the tests that show
     * another frame's call refused.
     */
    async invokeFrom(
      senderUrl: string,
      entry: ContractEntry,
      ...args: unknown[]
    ): Promise<unknown> {
      return handlerOf(entry)(eventFrom(senderUrl), ...args);
    },
    /** The channels registered, in order. */
    channels(): readonly string[] {
      return [...handlers.keys()];
    },
  };
}
