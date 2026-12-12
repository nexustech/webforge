import { MenuClearance } from "@webforge/editor-ui";
import { installMenuKeys } from "@webforge/engine";
import { t } from "@webforge/i18n";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createErrorReporter, installErrorReporting, rootErrorOptions } from "./error-reporting.js";
import { StartScreen } from "./start/StartScreen.js";
// Schemas word their problems in the editor's words (2.21).
import "./shell/form-messages.js";
import { shownTheme } from "../shared/editor-theme.js";
import { TITLE_BAR_HEIGHT } from "../shared/title-bar.js";
import {
  applyTheme,
  computerDark,
  markFirstRender,
  preloadEditorWhenIdle,
  reserveTitleBar,
  StartFailed,
} from "./startup.js";
import "./styles.css";
import { setFailureLog, showInDevConsole } from "./log.js";
import { setUsageLog } from "./usage.js";

// Bootstrap only; App is unit-tested and E2E tests cover this file.

const container = document.getElementById("root");
if (container === null) {
  throw new Error("Missing #root element in index.html");
}

// Errors become local crash reports (R3), from the first moment: names and frames, no messages.
const reportError = createErrorReporter(window.webforge.app.reportError);
installErrorReporting(window, reportError);
// Failures the editor handles go into the app's log, by code (R12).
setFailureLog(window.webforge.app.logFailure);
// What the editor does is counted in the usage summary, on this computer only (5.40, BD-1).
setUsageLog(window.webforge.app.recordUsage);

document.title = t("app.name");
// Shift+F10 opens context menus on macOS too, as it does on Windows (#287).
installMenuKeys(document);
// Dialogs open under the title bar, clear of the window's own controls (#1411).
reserveTitleBar(document.documentElement);

// The start-up screen in index.html shows until this root's first render replaces it (#887).
// While developing, React's errors also show in the console, as they would without these options.
const root = createRoot(
  container,
  rootErrorOptions(reportError, import.meta.env.DEV ? showInDevConsole : undefined),
);
markFirstRender(container);
try {
  // The editor's code loads only with a site open (#896): the start screen needs none of it. Once
  // main says a site is open, the code loads while the site and its editor state are read.
  const project = window.webforge.project;
  const editor = project
    .getCurrent()
    .then((current) =>
      current === null
        ? undefined
        : Promise.all([import("./editor-start.js"), project.readSite(), project.getUiState()]).then(
            ([code, site, uiState]) => code.editorFor(current, site, uiState),
          ),
    );
  const [info, preferences, showEditor] = await Promise.all([
    window.webforge.app.getInfo(),
    window.webforge.prefs.get(),
    editor,
  ]);
  // The theme before the first paint, so the window never flashes the other one: the computer's,
  // for a person who follows it (#1169).
  applyTheme(shownTheme(preferences.theme, computerDark(window)), window);

  // With a site open, the editor; otherwise, or when its site couldn't be read, the start screen
  // (1.8), which reloads the window once it has created or opened one.
  root.render(
    <StrictMode>
      {/* Every menu keeps below the title bar (#1536, #1713). */}
      <MenuClearance top={TITLE_BAR_HEIGHT}>
        {showEditor?.(info, preferences) ?? (
          <StartScreen info={info} preferences={preferences} api={window.webforge} />
        )}
      </MenuClearance>
    </StrictMode>,
  );
  // The start screen's site opens in this window, reloaded: its editor's code loads meanwhile (#945).
  if (showEditor === undefined) preloadEditorWhenIdle(() => import("./editor-start.js"));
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
