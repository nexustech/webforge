import { contextBridge, ipcRenderer } from "electron";
import { createCallEntry, createListen, createSubscribe } from "./api/call.js";
import { helpWindowApi } from "./api/help.js";

// The Help window's preload (5.4b): only its own small API, never ipcRenderer itself, and none of
// the editor's. Main refuses the editor's channels from this window too (`main/help-window.ts`).
contextBridge.exposeInMainWorld(
  "webforgeHelp",
  helpWindowApi(
    createCallEntry((channel, ...args) => ipcRenderer.invoke(channel, ...args)),
    // A page or look that fails its schema is dropped unlogged: the failure log is the editor's
    // (`app:log-failure` trusts its page only), and opening it to this window would widen it.
    createListen(createSubscribe(ipcRenderer), () => undefined),
  ),
);
