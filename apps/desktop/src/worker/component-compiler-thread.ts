import { parentPort } from "node:worker_threads";
import { compileComponent } from "@webforge/pipeline/compile-component";
import { createJobDispatch } from "./job-dispatch.js";

// The component compiler's thread, which does the compiling (component-compiler.ts).

const dispatch = createJobDispatch<"compile-component">(
  {
    "compile-component": ({ source }) => {
      const result = compileComponent(source);
      return result.status === "compiled"
        ? { type: "component-compiled", code: result.code }
        : { type: "component-refused", refusals: result.refusals };
    },
  },
  (message) => parentPort?.postMessage(message),
);
parentPort?.on("message", dispatch);
