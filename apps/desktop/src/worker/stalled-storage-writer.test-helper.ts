import { parentPort, workerData } from "node:worker_threads";
import { SiteFileWriter } from "@webforge/storage";
import { z } from "zod";
import { createWriterJobs, serveWriter } from "./writer-jobs.js";

// A storage writer thread for tests whose build holds one step for a while, as a disk that stalls
// on writes would (#2614): `workerData` names the step and how long. It holds the thread itself
// (`Atomics.wait`), as a synchronous SQLite call waiting on the disk does.

const port = parentPort;
if (port === null) {
  throw new Error("The stalled storage writer runs as a worker thread");
}
const { step, ms } = z
  .strictObject({ step: z.string().min(1), ms: z.number().int().positive() })
  .parse(workerData);
const sleeper = new Int32Array(new SharedArrayBuffer(4));
serveWriter(
  port,
  createWriterJobs(SiteFileWriter.open, (each, run) => {
    const result = run();
    if (each === step) Atomics.wait(sleeper, 0, 0, ms);
    return result;
  }),
);
