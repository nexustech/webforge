import { parentPort } from "node:worker_threads";
import { idOf, storageWriterMessageSchema } from "../shared/storage-writer-protocol.js";
import { createWriterJobs, writerHandlers } from "./writer-jobs.js";

// The storage writer thread (R13b, ADR 0013): a worker thread of the main process that prepares
// imports (reads, checks and hashes them) and stores them through a connection of its own, as the
// main process asks, as it does pasted and downloaded files and the clean-up as a site closes. The
// main process's store gate keeps everything else off the file while it writes; preparing needs
// no gate.

const port = parentPort;
if (port === null) {
  throw new Error("The storage writer runs as a worker thread");
}
const jobs = createWriterJobs();
const handlers = writerHandlers(jobs);

port.on("message", (message: unknown) => {
  const parsed = storageWriterMessageSchema.safeParse(message);
  if (!parsed.success) {
    // Answer what can be answered: a job the main process waits for would otherwise hold the
    // store gate for ever (#664), as a put-blobs past the protocol's limits would.
    const id = idOf(message);
    if (id !== undefined) port.postMessage({ id, outcome: { status: "failed" } });
    return;
  }
  if (parsed.data.type === "discard") {
    jobs.discard(parsed.data.prepared);
    return;
  }
  const { id, type, ...request } = parsed.data;
  // TypeScript can't link the handler looked up to its request; `WriterHandlers` types each one.
  const handle = handlers[type] as (each: typeof request, id: number) => unknown;
  // A job that throws, sync or not, is answered as failed, as one that can't be read is.
  void Promise.resolve()
    .then(() => handle(request, id))
    .then(
      (outcome) => port.postMessage({ id, outcome }),
      () => port.postMessage({ id, outcome: { status: "failed" } }),
    );
});
