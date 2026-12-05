import type { VersionsApi } from "../../shared/ipc/versions.js";
import type { Call } from "./call.js";

/** `window.webforge.versions`. */
export const versionsApi = (call: Call): VersionsApi => ({
  list: (sessionId) => call("listVersions", sessionId),
  save: (sessionId, version) => call("saveVersion", sessionId, version),
  update: (sessionId, id, update) => call("updateVersion", sessionId, id, update),
  delete: (sessionId, id) => call("deleteVersion", sessionId, id),
  readSite: (sessionId, id) => call("readVersionSite", sessionId, id),
  cleanUp: (sessionId) => call("cleanUpVersions", sessionId),
  openAsNewSite: (sessionId, id, name) => call("openVersionAsNewSite", sessionId, id, name),
});
