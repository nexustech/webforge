import type { z } from "zod";
import {
  type IpcName,
  type IpcRequest,
  type IpcResponse,
  ipcContract,
} from "../../shared/ipc-contract.js";

/** Sends one IPC request to the main process (`ipcRenderer.invoke` in the preload script). */
export type Invoke = (channel: string, ...args: unknown[]) => Promise<unknown>;

/**
 * Listens to messages from the main process on `channel` (`ipcRenderer.on` in the preload
 * script, without the event object). Returns a function that stops listening.
 */
export type Subscribe = (channel: string, listener: (...args: unknown[]) => void) => () => void;

/**
 * Listens to one of main's events (`appEvents.flushRequest`…), typed by its schema (#1986): the
 * listener is called with the message's arguments once they match `event.args`, and a message that
 * doesn't match never reaches it. Returns a function that stops listening.
 */
export type Listen = <A extends z.ZodTuple>(
  event: { readonly channel: string; readonly args: A },
  listener: (...args: z.output<A>) => void,
) => () => void;

/**
 * Builds a {@link Listen} on `subscribe`. A message that fails its event's schema is dropped and
 * `dropped` is told its channel, never its content: a silent drop would hide main and the preload
 * disagreeing about an event.
 */
export function createListen(subscribe: Subscribe, dropped: (channel: string) => void): Listen {
  return (event, listener) =>
    subscribe(event.channel, (...args) => {
      const parsed = event.args.safeParse(args);
      if (parsed.success) listener(...parsed.data);
      else dropped(event.channel);
    });
}

/**
 * Logs a dropped event through the editor's failure log (`app:log-failure`, R12), by its channel
 * only. Main caps that log at ten lines a minute, so a sender gone wrong can't flood it.
 */
export const logDroppedEvent =
  (call: Call) =>
  (channel: string): void => {
    call("logFailure", "ipc.event", `dropped ${channel}`).catch(() => undefined);
  };

/** The part of Electron's `ipcRenderer` a {@link Subscribe} listens with. */
export interface Listening {
  on(channel: string, listener: (event: unknown, ...args: unknown[]) => void): unknown;
  removeListener(channel: string, listener: (event: unknown, ...args: unknown[]) => void): unknown;
}

/**
 * The preload's one way to listen to main (#1986): `tools/biome/no-raw-ipc-send.grit` fails the
 * lint at an `ipcRenderer.on`, `once`, `addListener`, `prependListener` or `prependOnceListener`
 * anywhere else in the preload. Each preload (the editor's, the Help window's) builds its
 * {@link Subscribe} here, and its builders listen through {@link createListen}'s `listen`.
 */
export function createSubscribe(ipcRenderer: Listening): Subscribe {
  return (channel, listener) => {
    // Never hand the IpcRendererEvent (and its `sender`) to the renderer.
    const forward = (_event: unknown, ...args: unknown[]) => listener(...args);
    ipcRenderer.on(channel, forward);
    return () => {
      ipcRenderer.removeListener(channel, forward);
    };
  };
}

/** Calls the contract entry `name` and validates the response against its schema. */
export type Call = <N extends IpcName>(name: N, ...args: IpcRequest<N>) => Promise<IpcResponse<N>>;

/** Builds a {@link Call} on top of an IPC `invoke` function. */
export function createCall(invoke: Invoke): Call {
  return async (name, ...args) => {
    const entry = ipcContract[name];
    // TypeScript can't narrow the schema union by N; the parse result matches IpcResponse<N>.
    return entry.response.parse(await invoke(entry.channel, ...args)) as IpcResponse<typeof name>;
  };
}
