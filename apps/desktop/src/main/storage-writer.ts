import type { BlobAsset, NewBlob } from "@webforge/storage";
import {
  type CleanUpOutcome,
  type ImportSource,
  type PrepareOutcome,
  type PutBlobsOutcome,
  type StorageWriterMessage,
  type StoreOutcome,
  storageWriterAnswerSchema,
} from "../shared/storage-writer-protocol.js";
import type { WriterJobs } from "../worker/writer-jobs.js";

/** The parts of a `worker_threads` Worker the storage writer uses; a fake in tests. */
export type WriterThread = {
  postMessage(message: unknown, transfer?: readonly ArrayBuffer[]): void;
  on(event: "message", listener: (message: unknown) => void): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
  on(event: "exit", listener: (code: number) => void): unknown;
  terminate(): Promise<number>;
};

/** An import the writer has read, checked and hashed, ready to store. */
export type PreparedImport = Extract<PrepareOutcome, { status: "prepared" }> & {
  /** Which prepared bytes the writer keeps for it. */
  readonly token: number;
};

/** Where a prepared import goes: the open site's file, as a Media item's asset. */
type ImportTarget = {
  readonly sitePath: string;
  readonly mediaId: string;
  readonly originalName: string;
};

/** One of several prepared imports stored at once, and the Media item it's the asset of. */
export type ImportItem = {
  readonly prepared: PreparedImport;
  readonly mediaId: string;
  readonly originalName: string;
};

/**
 * Stores imports, pasted and downloaded files in the open site's file, and cleans it up as it
 * closes, off the main thread (R13b, ADR 0013, #664).
 */
/** How a clean-up runs: the blobs it keeps, and when it VACUUMs (see `CleanUpOptions`). */
type WriterCleanUpOptions = {
  readonly keep?: ReadonlySet<string>;
  readonly vacuum?: "bounded" | "always";
};

export type StorageWriter = {
  /**
   * Starts the thread now, if it isn't running, so the first import doesn't wait for it: starting
   * a thread takes the main thread a few milliseconds. When a site opens, which is idle time.
   */
  warm(): void;
  /**
   * Reads, checks and hashes a file, keeping its bytes for {@link store}: no gate needed, as it
   * doesn't touch the site's file. Never throws (a failure is `failed`).
   */
  prepare(
    fileName: string,
    source: ImportSource,
  ): Promise<PreparedImport | Exclude<PrepareOutcome, { status: "prepared" }>>;
  /** Stores a prepared import, while its caller holds the store gate alone. Never throws. */
  store(prepared: PreparedImport, target: ImportTarget): Promise<StoreOutcome>;
  /**
   * Stores several prepared imports in `sitePath`, in one transaction, in their order, all or
   * none: a new site's template images (#1852). Each prepared import is used up, stored or not.
   * While its caller holds the store gate alone, or has the file to itself. Never throws.
   */
  storeAll(sitePath: string, items: readonly ImportItem[]): Promise<StoreOutcome>;
  /** Forgets a prepared import that goes no further, such as one for a site that has closed. */
  discard(prepared: PreparedImport): void;
  /**
   * Stores files' bytes in `sitePath`, all or none, hashing them on the thread: a pasted Media
   * item's (with its asset, when `asset` says so), or files the site's code downloaded. A file with
   * a `hash` fails the lot, storing nothing, unless its bytes have it. While its
   * caller holds the store gate alone. Never throws.
   */
  putBlobs(
    sitePath: string,
    blobs: readonly NewBlob[],
    asset?: BlobAsset,
  ): Promise<PutBlobsOutcome>;
  /**
   * Cleans `sitePath` up with the file to itself: garbage collection, and a VACUUM when enough of
   * it is free as its site closes, or whenever any is for Version History's Clean up, keeping the
   * blobs `options` says to (4.6). Never throws.
   */
  cleanUp(sitePath: string, options?: WriterCleanUpOptions): Promise<CleanUpOutcome>;
  /**
   * Stops what the writer is doing, as closing the site does when it can wait no longer: the
   * thread ends, and an import it was storing fails. Its transaction is rolled back the next time
   * the file opens.
   */
  stop(): Promise<void>;
};

/** The id a message from the thread carries, if it carries one. */
function idOf(message: unknown): number | undefined {
  if (typeof message !== "object" || message === null || !("id" in message)) return undefined;
  return typeof message.id === "number" ? message.id : undefined;
}

/** Bytes that can move to the thread rather than be copied: those with a buffer of their own. */
function transferable(source: ImportSource): ArrayBuffer[] {
  if (!("data" in source)) return [];
  const { data } = source;
  return data.byteOffset === 0 &&
    data.byteLength === data.buffer.byteLength &&
    data.buffer instanceof ArrayBuffer
    ? [data.buffer]
    : [];
}

type Outcome = PrepareOutcome | StoreOutcome | PutBlobsOutcome | CleanUpOutcome;

/**
 * How the writer's thread went away when nothing asked it to: an error nothing in it caught (out of
 * memory too), or an exit with a code other than 0. A crash report says so (R3).
 */
export type WriterCrash = { readonly error: Error } | { readonly exitCode: number };

/**
 * The storage writer, in the thread `start` makes, started when the first import comes (or
 * {@link StorageWriter.warm}) and again after a stop or a crash. Answers are parsed; a thread that
 * ends fails what it was doing, and an answer that doesn't parse fails its step. A thread that
 * crashes is told to `onCrash`, once, for its report (R3); one that {@link StorageWriter.stop}
 * ended isn't.
 */
export function createStorageWriter(
  start: () => WriterThread,
  onCrash: (crash: WriterCrash) => void = () => undefined,
): StorageWriter {
  let thread: WriterThread | undefined;
  let nextId = 1;
  const pending = new Map<number, (outcome: Outcome) => void>();

  const failAll = () => {
    for (const settle of pending.values()) settle({ status: "failed" });
    pending.clear();
  };

  const running = (): WriterThread => {
    if (thread !== undefined) return thread;
    const started = start();
    started.on("message", (message) => {
      const answer = storageWriterAnswerSchema.safeParse(message);
      // An answer that doesn't parse still settles its step, as failed: an import left waiting
      // in its store step would hold the store gate, and every save behind it, for good.
      const id = answer.success ? answer.data.id : idOf(message);
      const settle = id === undefined ? undefined : pending.get(id);
      if (id === undefined || settle === undefined) return;
      pending.delete(id);
      settle(answer.success ? answer.data.outcome : { status: "failed" });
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

  /** Sends `message` with a new id and gives the thread's answer, or `failed`. */
  const ask = (
    message: (id: number) => StorageWriterMessage,
    transfer: ArrayBuffer[] = [],
  ): Promise<Outcome> => {
    const id = nextId++;
    return new Promise((resolve) => {
      pending.set(id, resolve);
      try {
        running().postMessage(message(id), transfer);
      } catch {
        pending.delete(id);
        resolve({ status: "failed" });
      }
    });
  };

  return {
    warm() {
      try {
        running();
      } catch {
        // It starts again with the first import, which then fails if it still can't.
      }
    },
    async prepare(fileName, source) {
      let token = 0;
      const outcome = await ask((id) => {
        token = id;
        return { id, type: "prepare", fileName, source };
      }, transferable(source));
      if (outcome.status === "prepared") return { ...outcome, token };
      // Another step's answer to a prepare is no answer at all.
      return outcome.status === "rejected" || outcome.status === "skipped"
        ? outcome
        : { status: "failed" };
    },
    async store(prepared, target) {
      const outcome = await ask((id) => ({
        id,
        type: "store",
        prepared: prepared.token,
        ...target,
      }));
      return outcome.status === "stored" ? outcome : { status: "failed" };
    },
    async storeAll(sitePath, items) {
      const outcome = await ask((id) => ({
        id,
        type: "store-all",
        sitePath,
        items: items.map(({ prepared, mediaId, originalName }) => ({
          prepared: prepared.token,
          mediaId,
          originalName,
        })),
      }));
      return outcome.status === "stored" ? outcome : { status: "failed" };
    },
    discard(prepared) {
      try {
        thread?.postMessage({ id: nextId++, type: "discard", prepared: prepared.token });
      } catch {
        // A thread that has ended has forgotten it anyway.
      }
    },
    async putBlobs(sitePath, blobs, asset) {
      // Copied, never moved: the caller may still use the bytes.
      const outcome = await ask((id) => ({
        id,
        type: "put-blobs",
        sitePath,
        blobs: blobs.map(({ data, mime, hash }) => ({
          data,
          mime,
          ...(hash === undefined ? {} : { hash }),
        })),
        ...(asset === undefined ? {} : { asset }),
      }));
      return outcome.status === "put" && outcome.hashes.length === blobs.length
        ? outcome
        : { status: "failed" };
    },
    async cleanUp(sitePath, options = {}) {
      const outcome = await ask((id) => ({
        id,
        type: "clean-up",
        sitePath,
        ...(options.keep === undefined ? {} : { keep: [...options.keep] }),
        ...(options.vacuum === undefined ? {} : { vacuum: options.vacuum }),
      }));
      return outcome.status === "cleaned" ? outcome : { status: "failed" };
    },
    async stop() {
      const current = thread;
      thread = undefined;
      failAll();
      await current?.terminate();
    },
  };
}

/**
 * A storage writer that runs on the calling thread, for tests. Same results, but it holds up its
 * thread while it reads and stores.
 */
export function createInlineStorageWriter(jobs: WriterJobs): StorageWriter {
  let nextToken = 1;
  return {
    warm: () => undefined,
    async prepare(fileName, source) {
      const token = nextToken++;
      const outcome = await jobs.prepare(token, fileName, source).catch(() => undefined);
      if (outcome === undefined) return { status: "failed" };
      return outcome.status === "prepared" ? { ...outcome, token } : outcome;
    },
    store: async (prepared, target) => jobs.store(prepared.token, target),
    storeAll: async (sitePath, items) =>
      jobs.storeAll(
        sitePath,
        items.map(({ prepared, mediaId, originalName }) => ({
          prepared: prepared.token,
          mediaId,
          originalName,
        })),
      ),
    discard: (prepared) => jobs.discard(prepared.token),
    putBlobs: async (sitePath, blobs, asset) => jobs.putBlobs(sitePath, blobs, asset),
    cleanUp: async (sitePath, options = {}) =>
      jobs.cleanUp(sitePath, {
        ...(options.keep === undefined ? {} : { keep: [...options.keep] }),
        ...(options.vacuum === undefined ? {} : { vacuum: options.vacuum }),
      }),
    stop: async () => undefined,
  };
}

/**
 * {@link createInlineStorageWriter}, its jobs loaded when it's first used: the default of a session
 * given no writer, as in tests. The app always gives its thread's, so main's start-up never loads
 * the jobs' code (#1852, `main-start.spec.ts`).
 */
export function createLazyInlineStorageWriter(): StorageWriter {
  let loaded: Promise<StorageWriter> | undefined;
  const writer = () => {
    loaded ??= import("../worker/writer-jobs.js").then(({ createWriterJobs }) =>
      createInlineStorageWriter(createWriterJobs()),
    );
    return loaded;
  };
  return {
    warm: () => undefined,
    prepare: async (fileName, source) => (await writer()).prepare(fileName, source),
    store: async (prepared, target) => (await writer()).store(prepared, target),
    storeAll: async (sitePath, items) => (await writer()).storeAll(sitePath, items),
    // Prepared by this writer, so its jobs are loaded already.
    // Never throws, as `discard` doesn't elsewhere: a failed load has nothing to forget.
    discard: (prepared) =>
      void writer()
        .then((loadedWriter) => loadedWriter.discard(prepared))
        .catch(() => undefined),
    putBlobs: async (sitePath, blobs, asset) => (await writer()).putBlobs(sitePath, blobs, asset),
    cleanUp: async (sitePath, options) => (await writer()).cleanUp(sitePath, options),
    stop: async () => undefined,
  };
}
