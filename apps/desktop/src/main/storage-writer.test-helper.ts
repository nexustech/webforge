import { WRITER_JOBS, writerOutcome } from "../shared/storage-writer-protocol.js";
import { createWriterJobs, type WriterJobs, writerHandlers } from "../worker/writer-jobs.js";
import type { StorageWriter } from "./storage-writer.js";

/**
 * A storage writer that runs on the calling thread, for tests (#1989): the thread's own handlers
 * (`writerHandlers`), each request checked against its job's schema first, as the thread checks
 * every message, so the protocol's limits hold here too (put-blobs' 1,000 files), and each outcome
 * against its job's, as main checks the thread's answers. A request that doesn't pass, or a job
 * that throws, is that job's `failed`, as the thread answers it. Same results as the thread, but it
 * holds up the calling thread while it reads and stores. `test-helpers-only-in-tests` keeps it out
 * of the app, whose sessions always have the thread's (`app.ts`).
 */
export function inlineStorageWriter(jobs: WriterJobs = createWriterJobs()): StorageWriter {
  const handlers = writerHandlers(jobs);
  // A message's id, as the thread is given one: a prepared import's token.
  let nextId = 1;
  return {
    warm: () => undefined,
    async ask(type, request) {
      const id = nextId++;
      if (!WRITER_JOBS[type].request.safeParse(request).success) {
        return writerOutcome(type, undefined);
      }
      const outcome = await Promise.resolve()
        .then(() => handlers[type](request, id))
        .catch(() => undefined);
      return writerOutcome(type, outcome);
    },
    discard: (prepared) => jobs.discard(prepared.token),
    stop: async () => undefined,
  };
}
