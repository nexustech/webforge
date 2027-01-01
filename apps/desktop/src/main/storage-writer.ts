import { ownBuffer } from "../shared/own-buffer.js";
import {
  idOf,
  type PreparedImport,
  storageWriterAnswerSchema,
  type WriterJobType,
  type WriterOutcomeOf,
  type WriterRequestOf,
  writerOutcome,
} from "../shared/storage-writer-protocol.js";

/** The parts of a `worker_threads` Worker the storage writer uses; a fake in tests. */
export type WriterThread = {
  postMessage(message: unknown, transfer?: readonly ArrayBuffer[]): void;
  on(event: "message", listener: (message: unknown) => void): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
  on(event: "exit", listener: (code: number) => void): unknown;
  terminate(): Promise<number>;
};

/**
 * Asks the writer to do a job of kind `T` from `K` (`WRITER_JOBS`), and gives what it answers:
 * that job's outcome, or its `failed` when there's no answer of its kind. Never throws.
 */
export type WriterAsk<K extends WriterJobType = WriterJobType> = <T extends K>(
  type: T,
  request: WriterRequestOf<T>,
) => Promise<WriterOutcomeOf<T>>;

/**
 * Stores imports, pasted and downloaded files in the open site's file, and cleans it up as it
 * closes, off the main thread (R13b, ADR 0013, #664). Each job is asked for by its kind, with its
 * request, as `WRITER_JOBS` pairs them: `writer.ask("prepare", { fileName, source })`.
 * - `prepare` reads, checks and hashes a file, keeping its bytes for `store`: no gate needed, as
 *   it doesn't touch the site's file;
 * - `store` stores a prepared import, while its caller holds the store gate alone;
 * - `build-site` builds a New Site's whole file beside its path, its prepared template images as
 *   Media items' assets and its site, in one transaction with one flush, then moves it into place
 *   (#2614, ADR 0029). No gate: no site has the file open. Each prepared image is used up, built
 *   or not;
 * - `read-site-zip` reads and checks a site's ZIP, and `read-version` a version of the open site,
 *   each kept in the thread to open as a new site (#2751). `read-version` locks the site's file for
 *   reading, so its caller holds the store gate alone;
 * - `build-read-site` builds that new site's whole file, as `build-site` does, from what was read,
 *   which is used up;
 * - `put-blobs` stores files' bytes, all or none, hashing them on the thread: a pasted Media item's
 *   (with its asset, when `asset` says so), or files the site's code downloaded. A file with a
 *   `hash` fails the lot, storing nothing, unless its bytes have it. While its caller holds the
 *   store gate alone. Copied to the thread, never moved: the caller may still use the bytes;
 * - `clean-up` cleans the file up with it to itself: garbage collection, and a VACUUM when enough
 *   of it is free as its site closes, or whenever any is for Version History's Clean up, keeping
 *   the blobs `keep` names (4.6).
 */
export type StorageWriter = {
  /**
   * Starts the thread now, if it isn't running, so the first import doesn't wait for it: starting
   * a thread takes the main thread a few milliseconds. When a site opens, which is idle time.
   */
  warm(): void;
  /** See {@link WriterAsk}. */
  readonly ask: WriterAsk;
  /** Forgets a prepared import that goes no further, such as one for a site that has closed. */
  discard(prepared: Pick<PreparedImport, "token">): void;
  /**
   * Stops what the writer is doing, as closing the site does when it can wait no longer: the
   * thread ends, and an import it was storing fails. Its transaction is rolled back the next time
   * the file opens.
   */
  stop(): Promise<void>;
};

/** What each kind of job may move to the thread rather than copy: an import's own bytes. */
const TRANSFERS: {
  readonly [T in WriterJobType]?: (request: WriterRequestOf<T>) => ArrayBuffer[];
} = {
  prepare: ({ source }) => ("data" in source ? ownBuffer(source.data) : []),
};

/**
 * How the writer's thread went away when nothing asked it to: an error nothing in it caught (out of
 * memory too), or an exit with a code other than 0. A crash report says so (R3).
 */
export type WriterCrash = { readonly error: Error } | { readonly exitCode: number };

/**
 * The storage writer, in the thread `start` makes, started when the first import comes (or
 * {@link StorageWriter.warm}) and again after a stop or a crash. Each answer is parsed against its
 * job's outcome; a thread that ends fails what it was doing, and an answer that doesn't parse, or
 * is another kind's, fails its step. A thread that
 * crashes is told to `onCrash`, once, for its report (R3); one that {@link StorageWriter.stop}
 * ended isn't.
 */
export function createStorageWriter(
  start: () => WriterThread,
  onCrash: (crash: WriterCrash) => void = () => undefined,
): StorageWriter {
  let thread: WriterThread | undefined;
  let nextId = 1;
  /** Each job waiting for its answer, by its message's id: settled with what came, or nothing. */
  const pending = new Map<number, (answer: unknown) => void>();

  const failAll = () => {
    for (const settle of pending.values()) settle(undefined);
    pending.clear();
  };

  const running = (): WriterThread => {
    if (thread !== undefined) return thread;
    const started = start();
    started.on("message", (message) => {
      // An answer that doesn't parse still settles its step, as failed: an import left waiting
      // in its store step would hold the store gate, and every save behind it, for good.
      const id = idOf(message);
      const settle = id === undefined ? undefined : pending.get(id);
      if (id === undefined || settle === undefined) return;
      pending.delete(id);
      const answer = storageWriterAnswerSchema.safeParse(message);
      settle(answer.success ? answer.data.outcome : undefined);
    });
    const ended = () => {
      if (thread === started) thread = undefined;
      failAll();
    };
    // Still the running thread: not one `stop` ended, nor one whose error was told already (an
    // error is followed by an exit).
    const crashed = (crash: WriterCrash) => {
      if (thread === started) onCrash(crash);
    };
    started.on("error", (error) => {
      crashed({ error });
      ended();
    });
    started.on("exit", (exitCode) => {
      if (exitCode !== 0) crashed({ exitCode });
      ended();
    });
    thread = started;
    return started;
  };

  return {
    warm() {
      try {
        running();
      } catch {
        // It starts again with the first import, which then fails if it still can't.
      }
    },
    ask(type, request) {
      const id = nextId++;
      return new Promise((resolve) => {
        // Checked against the job's own outcome: another kind's answer is no answer at all.
        const settle = (answer: unknown) => resolve(writerOutcome(type, answer));
        pending.set(id, settle);
        try {
          running().postMessage({ ...request, id, type }, TRANSFERS[type]?.(request) ?? []);
        } catch {
          pending.delete(id);
          settle(undefined);
        }
      });
    },
    discard(prepared) {
      try {
        thread?.postMessage({ id: nextId++, type: "discard", prepared: prepared.token });
      } catch {
        // A thread that has ended has forgotten it anyway.
      }
    },
    async stop() {
      const current = thread;
      thread = undefined;
      failAll();
      await current?.terminate();
    },
  };
}
