import { MenuClearance } from "@webforge/editor-ui";
import { StrictMode } from "react";
import type { Root } from "react-dom/client";
import { shownTheme } from "../shared/editor-theme.js";
import type { ProjectApi, ReadSiteResult } from "../shared/ipc/project.js";
import { openFailureMessage } from "../shared/open-failure.js";
import { TITLE_BAR_HEIGHT } from "../shared/title-bar.js";
import type { WebforgeApi } from "../shared/webforge-api.js";
import type { editorFor, ShowEditor } from "./editor-start.js";
import type { ReportError } from "./error-reporting.js";
import { reportFailure } from "./log.js";
import { StartScreen } from "./start/StartScreen.js";
import { applyTheme, computerDark, preloadEditorWhenIdle, StartFailed } from "./startup.js";

/** What the window starts with: the editor on the open site, or the start screen. */
export type WindowStart = {
  /** Draws the editor; none for the start screen. */
  readonly editor?: ShowEditor | undefined;
  /** Why the open site couldn't be shown, for the start screen to say (#3162). */
  readonly failed?: string;
};

/** What the start screen says of a site whose contents couldn't be read, by why. */
function unreadable(reason: Extract<ReadSiteResult, { status: "failed" }>["reason"]): string {
  switch (reason) {
    case "damaged":
      return openFailureMessage({ reason: "corrupt" });
    case "invalid":
      // Its file is whole, so never "damaged": what's wrong could be the app's own.
      return openFailureMessage({ reason: "unknown" });
    case "newer-format":
    case "older-format":
      return openFailureMessage({ reason });
  }
}

/**
 * Reads what the window starts with. The editor's code loads only with a site open (#896), by
 * `loadEditor`: the start screen needs none of it. Once main says a site is open, the code loads
 * while the site and its editor state are read.
 *
 * Opening a site checks its file, not what's in it, so reading that can still fail: the start
 * screen then says why (#3162), and main has closed the site. A failure to load the editor's code
 * is thrown, as nothing in the window works without it.
 */
export async function windowStart(
  project: Pick<ProjectApi, "getCurrent" | "readSite" | "getUiState">,
  loadEditor: () => Promise<{ readonly editorFor: typeof editorFor }>,
): Promise<WindowStart> {
  const current = await project.getCurrent();
  if (current === null) return {};
  const [code, site, uiState] = await Promise.all([
    loadEditor(),
    project.readSite().catch((error: unknown): ReadSiteResult => {
      // said: site.openFailed.unknown
      reportFailure("project.readSite", error);
      return { status: "failed", reason: "invalid" };
    }),
    project.getUiState().catch((error: unknown) => {
      // silent: the site opens in Design mode, with nothing it left out of Site Check.
      reportFailure("project.getUiState", error);
      return null;
    }),
  ]);
  if (site.status === "failed") return { failed: unreadable(site.reason) };
  return { editor: await code.editorFor(current, site, uiState) };
}

/** What {@link showWindow} works with. */
type ShowWindow = {
  readonly root: Pick<Root, "render">;
  readonly api: WebforgeApi;
  /** Loads the editor's code, a chunk of its own (#896). */
  readonly loadEditor: () => Promise<{ readonly editorFor: typeof editorFor }>;
  readonly reportError: ReportError;
};

/**
 * Draws the window: with a site open, the editor; otherwise, or when its site couldn't be read, the
 * start screen (1.8), which reloads the window once it has created or opened one.
 */
export async function showWindow({ root, api, loadEditor, reportError }: ShowWindow) {
  try {
    const [info, preferences, { editor: showEditor, failed }] = await Promise.all([
      api.app.getInfo(),
      api.prefs.get(),
      windowStart(api.project, loadEditor),
    ]);
    // The theme before the first paint, so the window never flashes the other one: the computer's,
    // for a person who follows it (#1169).
    applyTheme(shownTheme(preferences.theme, computerDark(window)), window);

    root.render(
      <StrictMode>
        {/* Every menu keeps below the title bar (#1536, #1713). */}
        <MenuClearance top={TITLE_BAR_HEIGHT}>
          {showEditor?.(info, preferences) ?? (
            <StartScreen info={info} preferences={preferences} api={api} failed={failed} />
          )}
        </MenuClearance>
      </StrictMode>,
    );
    // The start screen's site opens in this window, reloaded: its editor's code loads meanwhile (#945).
    if (showEditor === undefined) preloadEditorWhenIdle(loadEditor);
  } catch (error) {
    // Nothing to show without these: say so, with a way to try again, never leave the start-up
    // screen up (#887). The error becomes a crash report, as an uncaught one would.
    reportError("uncaught-error", error);
    root.render(
      <StrictMode>
        <StartFailed onRetry={() => window.location.reload()} />
      </StrictMode>,
    );
  }
}
