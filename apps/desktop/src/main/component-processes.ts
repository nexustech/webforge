import { join } from "node:path";
import type { AppElectron } from "./app-parts.js";
import type { CrashReporting } from "./diagnostics/crash-handlers.js";

/**
 * How to start each process that reads the code of a site's own components, by its script in `dir`:
 * one compiles them (6.22), another checks their types (#2167). `onCrash` writes a crash report.
 */
export function componentProcesses(
  { utilityProcess }: Pick<AppElectron, "utilityProcess">,
  dir: string,
  reportWorkerExit: CrashReporting["reportWorkerExit"],
) {
  return (script: "component-compiler" | "type-check") => ({
    start: (serviceName: string) =>
      utilityProcess.fork(join(dir, `${script}.js`), [], { serviceName }),
    onCrash: (exitCode: number) => reportWorkerExit(script, exitCode),
  });
}
