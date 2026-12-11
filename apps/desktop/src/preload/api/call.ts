import { mapEntriesOf } from "@webforge/model";
import type { z } from "zod";
import { appChannels } from "../../shared/ipc/app.js";
import type { ApiOf, ArgsOf, IpcChannels, IpcEntry, ResponseOf } from "../../shared/ipc-api.js";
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
  (call: CallEntry) =>
  (channel: string): void => {
    call(appChannels.logFailure, "ipc.event", `dropped ${channel}`).catch(() => undefined);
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
 * {@link Subscribe} here.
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

/**
 * Calls one contract entry (#1987): sends its channel with `args`, and checks the answer against its
 * response schema, so a wrong answer is a rejection, never a value of the wrong type.
 */
export type CallEntry = <E extends IpcEntry>(
  entry: E,
  ...args: ArgsOf<E>
) => Promise<ResponseOf<E>>;

/** Builds a {@link CallEntry} on top of an IPC `invoke` function. */
export function createCallEntry(invoke: Invoke): CallEntry {
  return async <E extends IpcEntry>(entry: E, ...args: ArgsOf<E>): Promise<ResponseOf<E>> =>
    // The schema is named as the type argument: inferred from `entry.response`, it would widen to
    // the entry's constraint, and the answer to `unknown`.
    checked<E["response"]>(entry.response, await invoke(entry.channel, ...sent(args)));
}

/**
 * `args` without trailing `undefined`s (#1987): an optional argument left out is left out of the
 * request too, as the schema's tuple takes it, rather than sent as an `undefined` in its place.
 */
const sent = (args: readonly unknown[]): unknown[] => {
  let length = args.length;
  while (length > 0 && args[length - 1] === undefined) length -= 1;
  return args.slice(0, length);
};

/** `answer`, checked against `schema`, typed by the schema. */
const checked = <S extends z.ZodType>(schema: S, answer: unknown): z.output<S> =>
  schema.parse(answer);

/**
 * A domain's API from its calls (#1987): each method calls its entry. A domain with logic of its
 * own (an event, an argument reshaped) spreads this and adds what it needs.
 */
export const callsOf = <C extends IpcChannels>(call: CallEntry, channels: C): ApiOf<C> =>
  mapEntriesOf<C, ApiOf<C>>(
    channels,
    (_method, entry) =>
      (...args) =>
        call(entry, ...args),
  );

/** Builds a {@link Call} on top of an IPC `invoke` function. */
export function createCall(invoke: Invoke): Call {
  return async (name, ...args) => {
    const entry = ipcContract[name];
    // TypeScript can't narrow the schema union by N; the parse result matches IpcResponse<N>.
    return entry.response.parse(await invoke(entry.channel, ...args)) as IpcResponse<typeof name>;
  };
}
