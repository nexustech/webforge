import { type ProjectApi, projectChannels, projectEvents } from "../../shared/ipc/project.js";
import { type CallEntry, callsOf, type Listen } from "./call.js";

/** `window.webforge.project`: its calls, and what main sends it. */
export const projectApi = (call: CallEntry, listen: Listen): ProjectApi => ({
  ...callsOf(call, projectChannels),
  onChosen: (listener) => listen(projectEvents.chosen, listener),
  onAsking: (listener) => listen(projectEvents.asking, listener),
  onAskingUnsaved: (listener) => listen(projectEvents.askingUnsaved, listener),
});
