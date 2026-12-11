import { type AppApi, appChannels, appEvents } from "../../shared/ipc/app.js";
import { projectInternalChannels } from "../../shared/ipc/project.js";
import { type CallEntry, callsOf, type Listen } from "./call.js";

/** `window.webforge.app`: its calls, and what main sends it. */
export const appApi = (call: CallEntry, listen: Listen): AppApi => ({
  ...callsOf(call, appChannels),
  onRunCommand: (run) => listen(appEvents.runCommand, run),
  onCopyKept: (kept) => listen(appEvents.copyKept, kept),
  onFlushRequest: (save) =>
    listen(appEvents.flushRequest, (id) => {
      // Answer even if saving failed: the window must still be able to close.
      void save()
        .catch(() => undefined)
        .then(() => call(projectInternalChannels.flushed, id));
    }),
  onSitePicture: (draw, done) =>
    listen(appEvents.sitePicture, (id, step) => {
      if (step === "done") {
        done();
        return;
      }
      // Answer even if drawing failed: the main process then takes no picture.
      void draw()
        .catch(() => false)
        .then((drawn) => call(projectInternalChannels.sitePictureDrawn, id, drawn));
    }),
});
