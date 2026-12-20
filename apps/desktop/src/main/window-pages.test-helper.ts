import type { PageWindow } from "./window-pages.js";

type Navigation = { readonly isMainFrame: boolean; readonly isSameDocument: boolean };

/** A window whose `webContents` keeps its listeners by event, and can fire them. */
export function fakePageWindow() {
  const listeners = new Map<string, ((details?: Navigation) => void)[]>();
  const window: PageWindow = {
    webContents: {
      on: ((event: string, listener: (details?: Navigation) => void) => {
        listeners.set(event, [...(listeners.get(event) ?? []), listener]);
      }) as PageWindow["webContents"]["on"],
    },
  };
  return {
    window,
    listeners,
    /** The window starts loading: a reload, by default. */
    navigate: (details: Navigation = { isMainFrame: true, isSameDocument: false }) => {
      for (const listener of listeners.get("did-start-navigation") ?? []) listener(details);
    },
    fire: (event: "destroyed" | "render-process-gone") => {
      for (const listener of listeners.get(event) ?? []) listener();
    },
  };
}
