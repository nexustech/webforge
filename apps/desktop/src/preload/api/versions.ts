import { type VersionsApi, versionsEvents } from "../../shared/ipc/versions.js";
import type { Call, Subscribe } from "./call.js";

/** `window.webforge.versions`. */
export const versionsApi = (call: Call, subscribe: Subscribe): VersionsApi => ({
  list: (sessionId) => call("listVersions", sessionId),
  save: (sessionId, version) => call("saveVersion", sessionId, version),
  update: (sessionId, id, update) => call("updateVersion", sessionId, id, update),
  delete: (sessionId, id) => call("deleteVersion", sessionId, id),
  readSite: (sessionId, id) => call("readVersionSite", sessionId, id),
  addPicture: (sessionId, id, site, page) => call("addVersionPicture", sessionId, id, site, page),
  onSaved: (listener) =>
    subscribe(versionsEvents.saved.channel, (...args) => {
      const parsed = versionsEvents.saved.args.safeParse(args);
      if (parsed.success) listener(...parsed.data);
    }),
  cleanUp: (sessionId) => call("cleanUpVersions", sessionId),
  openAsNewSite: (sessionId, id, name) => call("openVersionAsNewSite", sessionId, id, name),
});
