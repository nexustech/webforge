import type { CommandHost } from "@webforge/commands";
import type { ComponentsApi } from "../../shared/ipc/components.js";
import { callMain } from "../call-main.js";
import { reportFailure } from "../log.js";

/**
 * The check of code an AI has just written for this site (C10, #2169): main's own (C8), sealed off,
 * asked for by nothing else here. When its asker gives up, the check ends too, so the next one
 * doesn't wait for it (#3157).
 */
export function componentChecker(
  api: Pick<ComponentsApi, "check" | "cancelCheck">,
  sessionId: () => string,
): CommandHost["checkComponent"] {
  return async (source, signal) => {
    if (signal.aborted) return { status: "failed" };
    const operationId = crypto.randomUUID();
    signal.addEventListener("abort", () => {
      // silent: nobody waits for it, and main ends every check in time by itself.
      void callMain(() => api.cancelCheck(operationId), { context: "ai.component.cancelCheck" });
    });
    try {
      const [result, { verdictOf }] = await Promise.all([
        api.check(sessionId(), operationId, source),
        import("./component-tools.js"),
      ]);
      return verdictOf(result);
    } catch (error) {
      // silent: the AI that asked is told it couldn't be checked, which isn't the code's fault.
      reportFailure("ai.component.check", error);
      return { status: "failed" };
    }
  };
}
