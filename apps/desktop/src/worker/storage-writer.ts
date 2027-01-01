import { parentPort } from "node:worker_threads";
import { createWriterJobs, serveWriter } from "./writer-jobs.js";

// The storage writer thread (R13b, ADR 0013): a worker thread of the main process that prepares
// imports (reads, checks and hashes them) and stores them through a connection of its own, as the
// main process asks, as it does pasted and downloaded files, the clean-up as a site closes, and a
// New Site file, which it builds whole (#2614, ADR 0029). A thread of its own, on this script, reads
// each site's ZIP or version opened as a new site and builds that one's file (#2751). The main
// process's store gate keeps everything else off the open site's file while it writes, or while a
// version is read from it; preparing and building need no gate.

const port = parentPort;
if (port === null) {
  throw new Error("The storage writer runs as a worker thread");
}
serveWriter(port, createWriterJobs());
