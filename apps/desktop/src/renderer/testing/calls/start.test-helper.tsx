import { render } from "@testing-library/react";
import { createSite } from "@webforge/model";
import type { AppInfo } from "../../../shared/ipc/app.js";
import { DEFAULT_PREFERENCES } from "../../../shared/ipc/prefs.js";
import type { ProjectApi, ProjectResult } from "../../../shared/ipc/project.js";
import type { TemplateSummary } from "../../../shared/ipc/templates.js";
import type { RecentSite } from "../../../shared/ipc-contract.js";
import type { WebforgeApi } from "../../../shared/webforge-api.js";
import { endSiteOpening } from "../../start/open-site.js";
import { StartScreen } from "../../start/StartScreen.js";
import { showWindow } from "../../window-start.js";
import { FAKE_STATUS } from "../fake-assistant.js";
import { fakePreloadApi } from "../preload.js";
import type { PreloadOverrides } from "../preload-api.js";
import type { CallEntry } from "./call-judge.test-helper.js";

// The start screen and the window's start (#3162), as the calls check's entries draw them: for
// `project`'s, `templates`' and `prefs`' calls alike.

const INFO: AppInfo = { name: "Webforge", version: "1.0.0" };

export const OPEN_SITE = {
  sessionId: "9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d",
  name: "Bakery",
  fileName: "Bakery.wforge",
  formatVersion: 1,
  syncService: null,
};

/**
 * A new site saved but not opened, as the person kept working on the open one (#2751): a cancel, by
 * its kind, that they must be told of all the same.
 */
export const SAVED_NOT_OPENED = {
  "canceled, once saved": {
    status: "canceled",
    made: { fileName: "Bakery.wforge", folder: "Sites" },
  },
} as const satisfies Readonly<Record<string, ProjectResult>>;

const OPENED: ProjectResult = { status: "opened", project: OPEN_SITE };

const BAKERY: RecentSite = {
  id: "a".repeat(32),
  name: "Rosa's Bakery",
  fileName: "Rosa's Bakery.wforge",
  folder: "Sites",
  lastOpened: "2026-10-20T09:00:00.000Z",
  lastEdited: null,
  thumbnail: null,
  missing: false,
  pinned: false,
  open: false,
};

/** A template that's an example too, so Try an Example is offered. */
const TEMPLATE: TemplateSummary = {
  id: "cafe",
  category: "food",
  example: true,
  pages: 1,
  pageList: [{ id: "home", title: "Home", home: true, staysPage: false }],
  theme: "bistro",
  thumbnail: null,
};

/** What main tells the window while it works. */
type Told = Pick<ProjectApi, "onChosen" | "onAsking" | "onAskingUnsaved">;
const listeners = new Set<() => void>();
export const told: Told = {
  onChosen: (listener) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  onAsking: () => () => undefined,
  onAskingUnsaved: () => () => undefined,
};
/** Another window: the last run's site opened, so its window waits to start over. */
export const resetStart = () => {
  endSiteOpening();
  listeners.clear();
};

/** Main says that a file has been chosen in its dialog. */
export const chosen = () => {
  for (const listener of listeners) listener();
};

/** Main as the start screen's calls find it, answering well but for `given`. */
export const startApi = (given: PreloadOverrides = {}): WebforgeApi =>
  fakePreloadApi({
    ...given,
    app: { getInfo: async () => INFO, hasCrashNotice: async () => false, ...given.app },
    prefs: {
      get: async () => DEFAULT_PREFERENCES,
      set: async () => DEFAULT_PREFERENCES,
      ...given.prefs,
    },
    templates: { list: async () => [TEMPLATE], ...given.templates },
    assistant: {
      status: async () => ({ ...FAKE_STATUS, enabled: false }),
      ...given.assistant,
    },
    updates: { status: async () => ({ state: "idle" }), ...given.updates },
    project: {
      ...told,
      create: async () => OPENED,
      open: async () => OPENED,
      openZip: async () => OPENED,
      openRecent: async () => OPENED,
      newSiteLanguage: async () => "en",
      listRecent: async () => [BAKERY],
      pinRecent: async () => null,
      removeRecent: async () => null,
      clearRecent: async () => null,
      getCurrent: async () => null,
      ...given.project,
    },
  });

/** Draws the start screen, with one recent site, on `domain`'s calls of {@link startApi}. */
export const startScreen =
  (domain: "project" | "templates" | "prefs", given: PreloadOverrides = {}): CallEntry["draw"] =>
  (give) => {
    resetStart();
    const api = startApi(given);
    give(api[domain]);
    render(
      <StartScreen
        info={INFO}
        preferences={DEFAULT_PREFERENCES}
        api={api}
        restart={() => undefined}
        locale="en-GB"
      />,
    );
    return undefined;
  };

/**
 * Starts the window on `domain`'s calls, with a site open: what stands for the editor names it, as
 * the editor's own code and what it draws are other entries' to try.
 */
export const windowStarting =
  (domain: "project" | "prefs" | "app", given: PreloadOverrides = {}): CallEntry["draw"] =>
  (give) => {
    resetStart();
    const site = createSite({
      name: "Bakery",
      language: "en",
      homeTitle: "Home",
      notFoundTitle: "404",
    });
    const api = startApi({
      ...given,
      project: {
        getCurrent: async () => OPEN_SITE,
        readSite: async () => ({ status: "ok", site }),
        getUiState: async () => ({ editorMode: "design", siteCheckIgnored: [] }),
        ...given.project,
      },
    });
    give(api[domain]);
    const drawn = render(<div />);
    void showWindow({
      root: { render: (node) => drawn.rerender(node) },
      api,
      loadEditor: async () => ({ editorFor: async () => () => <h1>Bakery</h1> }),
      reportError: () => undefined,
    });
    return undefined;
  };
