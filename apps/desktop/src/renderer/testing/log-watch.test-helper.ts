import { vi } from "vitest";
import { setFailureLog } from "../log.js";
import { setUsageLog } from "../usage.js";

/**
 * The failure log's contexts from now on, in order (`reportFailure`, #2596), so a test can say
 * what was logged and how often; `stop` stops recording.
 */
export function failureContexts(): {
  readonly logged: readonly string[];
  readonly stop: () => void;
} {
  const logged: string[] = [];
  setFailureLog(async (context) => {
    logged.push(context);
  });
  return { logged, stop: () => setFailureLog(undefined) };
}

/** The console's methods a value could be written by. */
const CONSOLE = ["log", "info", "warn", "error", "debug", "trace"] as const;

/**
 * Watches everywhere the editor writes something down (#1794): the failure log (`reportFailure`,
 * which main's `logFailure` writes), the usage summary (`recordUsage`), and the console. `holds`
 * says whether any of it held `value`; `stop` puts each back.
 */
export function watchLogs(): {
  readonly holds: (value: string) => boolean;
  readonly stop: () => void;
} {
  const written: unknown[] = [];
  setFailureLog(async (...args) => {
    written.push(args);
  });
  setUsageLog(async (usage) => {
    written.push(usage);
  });
  const spies = CONSOLE.map((method) =>
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      written.push(args);
    }),
  );
  /** As text, an error's message and stack too, which `JSON.stringify` leaves out. */
  const text = (each: unknown): string =>
    Array.isArray(each)
      ? each.map(text).join(" ")
      : each instanceof Error
        ? `${each.message} ${each.stack ?? ""}`
        : typeof each === "string"
          ? each
          : (JSON.stringify(each) ?? String(each));
  return {
    holds: (value) => written.some((each) => text(each).includes(value)),
    stop: () => {
      setFailureLog(undefined);
      setUsageLog(undefined);
      for (const spy of spies) spy.mockRestore();
    },
  };
}
