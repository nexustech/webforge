import { useEffect, useState } from "react";
import type { StoreApi } from "zustand/vanilla";
import type { AppApi } from "../../shared/ipc/app.js";
import type { ProjectApi } from "../../shared/ipc/project.js";
import type { EditorSession } from "../editor/editor-session.js";
import { createAutosave, type SaveStatus } from "./autosave.js";
import type { LoadedSite } from "./load-site.js";
import { installSaveTriggers, type SavingFirst } from "./save-triggers.js";
import { siteSession } from "./site-session.js";
import { windowSaved } from "./window-saved.js";

/** The parts of `window.webforge` autosave uses; injectable for tests. */
export type AutosaveApi = {
  readonly project: Pick<ProjectApi, "commit">;
  readonly app: Pick<AppApi, "onFlushRequest">;
};

/**
 * Autosaves the session's site while a site file is open (`loaded?.kind === "file"`), with the save
 * triggers of P2. Returns the save status to show, or `undefined` for a site in memory only. `api`
 * defaults to the preload API. `siteWide` says when a change waits for a version (4.6).
 */
export function useAutosave(
  session: EditorSession,
  loaded: LoadedSite | undefined,
  api: AutosaveApi | undefined,
  siteWide: SavingFirst,
): StoreApi<{ readonly status: SaveStatus }> | undefined {
  const [status, setStatus] = useState<StoreApi<{ readonly status: SaveStatus }>>();

  useEffect(() => {
    if (loaded === undefined) return undefined;
    const { project, app } = api ?? window.webforge;
    if (loaded.kind === "memory") {
      // Nothing to save, which main asks all the same: a copy of a site that can't be read (#3018).
      return app.onFlushRequest(async () => windowSaved("saved"));
    }
    const autosave = createAutosave({
      document: session.history.document,
      saved: loaded.saved,
      commit: (changes) => project.commit(siteSession(), changes),
    });
    const removeTriggers = installSaveTriggers({
      target: window,
      autosave,
      ui: session.ui,
      onFlushRequest: (save) => app.onFlushRequest(save),
      beforeSave: () => session.sendHeldText(),
      siteWide,
    });
    setStatus(autosave.status);
    return () => {
      removeTriggers();
      autosave.dispose();
    };
  }, [session, loaded, api, siteWide]);

  return status;
}
