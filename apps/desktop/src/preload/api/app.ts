import { type AppApi, appChannels, appEvents } from "../../shared/ipc/app.js";
import { projectInternalChannels } from "../../shared/ipc/project.js";
import { type CallEntry, callsOf, type Listen } from "./call.js";

/** `window.webforge.app`: its calls, and what main sends it. */
export const appApi = (call: CallEntry, listen: Listen): AppApi => ({
  ...callsOf(call, appChannels),
  onRunCommand: (run) => listen(appEvents.runCommand, run),
  onCopyKept: (kept) => listen(appEvents.copyKept, kept),
  onFlushRequest: (save) =>
    listen(appEvents.flushRequest, (id, leaving) => {
      // Answer even if saving failed: main then asks the person before anything is lost.
      void save(leaving)
        .catch(() => "not-saved" as const)
        .then((answer) => call(projectInternalChannels.flushed, id, answer));
    }),
});
