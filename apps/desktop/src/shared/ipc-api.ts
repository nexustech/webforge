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
export type RequestOf<E extends IpcEntry> = z.output<E["request"]>;

/**
 * Every argument list `entry`'s request schema accepts, before it's parsed: what a test may send to
 * show main parsing it (a plain string where the contract brands an id).
 */
export type RequestInputOf<E extends IpcEntry> =
  z.input<E["request"]> extends infer A extends readonly unknown[] ? A : never;

/** The arguments `entry`'s handler gets, once main has parsed the request. */
type ParsedRequestOf<E extends IpcEntry> = z.output<E["request"]>;

/** What `entry` answers the renderer, once the preload has checked it. */
export type ResponseOf<E extends IpcEntry> = z.output<E["response"]>;

/** The method `window.webforge` gives `entry`. */
type MethodOf<E extends IpcEntry> = (...args: RequestOf<E>) => Promise<ResponseOf<E>>;

/** A domain's API, one method for each of its calls. */
export type ApiOf<C extends IpcChannels> = { readonly [K in keyof C]: MethodOf<C[K]> };

/**
 * What main's handler for `entry` may give back: the response, or nothing for a call that answers
 * `null` (main sends the `null`, so no handler writes `return null`).
 */
type HandlerAnswerOf<E extends IpcEntry> =
  | z.input<E["response"]>
  // biome-ignore lint/suspicious/noConfusingVoidType: a handler that returns nothing answers `null`.
  | (null extends z.input<E["response"]> ? undefined | void : never);

/** Main's handler for `entry`: the parsed request, answered now or later. */
export type HandlerOf<E extends IpcEntry> = (
  ...args: ParsedRequestOf<E>
) => HandlerAnswerOf<E> | Promise<HandlerAnswerOf<E>>;

/** What main implements for a domain: a handler for each of its calls. */
export type ImplOf<C extends IpcChannels> = { readonly [K in keyof C]: HandlerOf<C[K]> };
