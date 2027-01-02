import { parentPort } from "node:worker_threads";
import types from "virtual:webforge-type-files";
import { createTypeCheck } from "@webforge/pipeline/check-types";
import { createJobDispatch } from "./job-dispatch.js";

// The type check's thread, which does the checking (type-check.ts). TypeScript and the texts it
// knows are in this code: nothing is read from the disk.

const check = createTypeCheck(types);
// JavaScript's library and React's types are read at the first check: now, as the process starts,
// and not in the first component's own time.
check("");

const dispatch = createJobDispatch<"check-types">(
  {
    "check-types": ({ source }) => {
      // Asked first, to hear that the process has started.
      if (source === "") return { type: "types-checked", found: [], inDescription: [] };
      const checked = check(source);
      return checked === undefined
        ? { type: "types-unread" }
        : { type: "types-checked", ...checked };
    },
  },
  (message) => parentPort?.postMessage(message),
);
parentPort?.on("message", dispatch);
