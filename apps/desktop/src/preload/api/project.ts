import { type ProjectApi, projectEvents } from "../../shared/ipc/project.js";
import type { Call, Subscribe } from "./call.js";

/** `window.webforge.project`. */
export const projectApi = (call: Call, subscribe: Subscribe): ProjectApi => ({
  create: (request) => call("createProject", request),
  open: () => call("openProject"),
  saveZip: (sessionId) => call("saveSiteZip", sessionId),
  keptCopy: (sessionId) => call("keptCopy", sessionId),
  saveKeptCopy: (sessionId) => call("saveKeptCopy", sessionId),
  openZip: () => call("openSiteZip"),
  onChosen: (listener) =>
    subscribe(projectEvents.chosen.channel, (...args) => {
      if (projectEvents.chosen.args.safeParse(args).success) listener();
    }),
  onAsking: (listener) =>
    subscribe(projectEvents.asking.channel, (...args) => {
      if (projectEvents.asking.args.safeParse(args).success) listener();
    }),
  takeBusinessAbout: (sessionId) => call("takeBusinessAbout", sessionId),
  getCurrent: () => call("getCurrentProject"),
  readSite: () => call("readSite"),
  listRecent: () => call("listRecentSites"),
  openRecent: (id) => call("openRecentSite", id),
  pinRecent: (id, pinned) => call("pinRecentSite", id, pinned),
  removeRecent: (id) => call("removeRecentSite", id),
  clearRecent: () => call("clearRecentSites"),
  close: (sessionId) => call("closeProject", sessionId),
  commit: (sessionId, changes) => call("commitSite", sessionId, [...changes]),
  getUiState: () => call("getUiState"),
  setUiState: (sessionId, state) => call("setUiState", sessionId, state),
});
