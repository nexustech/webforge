import { parentPort } from "node:worker_threads";
import { compileComponent } from "@webforge/pipeline/compile-component";
import { createJobDispatch } from "./job-dispatch.js";

// The component compiler's thread, which does the compiling (component-compiler.ts).

const dispatch = createJobDispatch<"compile-component">(
  {
    "compile-component": ({ source }) => {
      const result = compileComponent(source);
      const { status, ...answer } = result;
      return "code" in answer
        ? { type: "component-compiled", ...answer }
        : { type: "component-refused", ...answer };
    },
  },
  (message) => parentPort?.postMessage(message),
);
parentPort?.on("message", dispatch);
