import { contextBridge, ipcRenderer, webUtils } from "electron";
import { createSubscribe } from "./api/call.js";
import { createWebforgeApi } from "./api.js";

// Expose only the typed API, never ipcRenderer itself.
contextBridge.exposeInMainWorld(
  "webforge",
  createWebforgeApi(
    (channel, ...args) => ipcRenderer.invoke(channel, ...args),
    createSubscribe(ipcRenderer),
    // A dropped file's path goes to the main process, never to the renderer (R13b).
    (file) => webUtils.getPathForFile(file),
  ),
);
