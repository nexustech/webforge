import type { z } from "zod";

// One definition per IPC call (#1987): a domain's calls are keyed by the method name
// `window.webforge.<domain>` gives each, and its API type, the preload's methods and main's
// handlers all come from that one record.

/** One IPC call's contract: its channel, and the schemas of its request and its response. */
export interface IpcEntry {
  /** The wire channel, `<domain>:<call>`. */
  readonly channel: string;
  /** Its arguments' schema: main refuses a request that doesn't match it. */
  readonly request: z.ZodTuple;
  /** Its answer's schema: both ends check the answer against it. */
  readonly response: z.ZodType;
}

/** A domain's calls, keyed by the method name its API gives each (`list`, `keep`). */
export type IpcChannels = { readonly [method: string]: IpcEntry };

/**
 * The arguments `entry` is called with: its request schema's parsed type (`z.output`), which the
 * renderer holds, such as an `OwnTheme`. Not `z.input`, on purpose (coordinating session, #1987): a
 * preprocessed field's input type is `unknown`, so the API would take anything there. Main parses
 * every request again either way.
 */
type RequestOf<E extends IpcEntry> = z.output<E["request"]>;

/**
 * Every argument list `entry`'s request schema accepts, before it's parsed: what a test may send to
 * show main parsing it (a plain string where the contract brands an id).
 */
export type RequestInputOf<E extends IpcEntry> =
  z.input<E["request"]> extends infer A extends readonly unknown[] ? A : never;

/** What `entry` answers the renderer, once the preload has checked it. */
export type ResponseOf<E extends IpcEntry> = z.output<E["response"]>;

/**
 * The arguments the renderer calls `entry` with: its parsed request, with each array argument taken
 * as readonly, as the renderer holds them (`readonly string[]`). The call only sends them.
 */
export type ArgsOf<E extends IpcEntry> =
  RequestOf<E> extends infer A extends readonly unknown[]
    ? { [I in keyof A]: ReadonlyArg<A[I]> }
    : never;

/**
 * An argument with its arrays and tuples readonly, an optional or nullable one's too: a naked type
 * parameter, so the condition distributes over a union (`string[] | undefined`).
 */
type ReadonlyArg<T> = T extends readonly unknown[] ? Readonly<T> : T;

/** The method `window.webforge` gives `entry`. */
type MethodOf<E extends IpcEntry> = (...args: ArgsOf<E>) => Promise<ResponseOf<E>>;

/** A domain's API, one method for each of its calls. */
export type ApiOf<C extends IpcChannels> = { readonly [K in keyof C]: MethodOf<C[K]> };

/**
 * A domain's API with its hand-written methods `X` (#1987): its events, and the few calls with
 * logic of their own. None may share a name with a generated method, so a hand-written one can't
 * silently replace it: `X` with such a key fails to compile.
 */
export type DomainApi<
  C extends IpcChannels,
  X extends { readonly [K in keyof X]: K extends keyof C ? never : unknown },
> = ApiOf<C> & X;

/**
 * What main's handler for `entry` may give back: the response's parsed type (`z.output`), or nothing
 * for a call that answers `null` (main sends the `null`, so no handler writes `return null`). Not
 * `z.input`, which would check a handler less: a preprocessed field's input type is `unknown`.
 */
type HandlerAnswerOf<E extends IpcEntry> =
  | z.output<E["response"]>
  // biome-ignore lint/suspicious/noConfusingVoidType: a handler that returns nothing answers `null`.
  | (null extends z.output<E["response"]> ? undefined | void : never);

/** Main's handler for `entry`: the parsed request ({@link RequestOf}), answered now or later. */
export type HandlerOf<E extends IpcEntry> = (
  ...args: RequestOf<E>
) => HandlerAnswerOf<E> | Promise<HandlerAnswerOf<E>>;

/** What main implements for a domain: a handler for each of its calls. */
export type ImplOf<C extends IpcChannels> = { readonly [K in keyof C]: HandlerOf<C[K]> };
