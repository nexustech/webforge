import { parentPort, workerData } from "node:worker_threads";
import { SiteFileWriter } from "@webforge/storage";
import { z } from "zod";
import { createWriterJobs, serveWriter } from "./writer-jobs.js";

// A storage writer thread for tests whose build holds one step for a while, as a disk that stalls
// on writes would (#2614): `workerData` names the step and how long. It holds the thread itself
// (`Atomics.wait`), as a synchronous SQLite call waiting on the disk does. The step may also be
// reading a site to open as a new one: "read-site-zip" or "read-version" (#2751).

const port = parentPort;
if (port === null) {
  throw new Error("The stalled storage writer runs as a worker thread");
}
const { step, ms } = z
  .strictObject({ step: z.string().min(1), ms: z.number().int().positive() })
  .parse(workerData);
const sleeper = new Int32Array(new SharedArrayBuffer(4));
/** Holds the thread after `each`, if that's the step to hold. */
const holdAfter = (each: string) => {
  if (each === step) Atomics.wait(sleeper, 0, 0, ms);
};
const jobs = createWriterJobs(SiteFileWriter.open, (each, run) => {
  const result = run();
  holdAfter(each);
  return result;
});
serveWriter(port, {
  ...jobs,
  async readSiteZip(id, path) {
    const read = await jobs.readSiteZip(id, path);
    holdAfter("read-site-zip");
    return read;
  },
  readVersion(id, sitePath, version) {
    const read = jobs.readVersion(id, sitePath, version);
    holdAfter("read-version");
    return read;
  },
});
