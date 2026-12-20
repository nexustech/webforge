import type { PageWindow } from "./window-pages.js";

type Navigation = {
  readonly url: string;
  readonly isMainFrame: boolean;
  readonly isSameDocument: boolean;
};

/** The editor's page, as the installed app shows it. */
export const EDITOR_PAGE = "webforge-app://editor/index.html?theme=dark";

/** A window whose `webContents` keeps its listeners by event, and can fire them. */
export function fakePageWindow() {
  const listeners = new Map<string, ((details?: Navigation) => void)[]>();
  const window: PageWindow = {
    webContents: {
      getURL: () => EDITOR_PAGE,
      on: ((event: string, listener: (details?: Navigation) => void) => {
        listeners.set(event, [...(listeners.get(event) ?? []), listener]);
      }) as PageWindow["webContents"]["on"],
    },
  };
  return {
    window,
    listeners,
    /** The window starts loading: a reload of the editor's page, unless `details` say otherwise. */
    navigate: (details: Partial<Navigation> = {}) => {
      const navigation = { url: EDITOR_PAGE, isMainFrame: true, isSameDocument: false, ...details };
      for (const listener of listeners.get("did-start-navigation") ?? []) listener(navigation);
    },
    fire: (event: "destroyed" | "render-process-gone") => {
      for (const listener of listeners.get(event) ?? []) listener();
    },
  };
}
