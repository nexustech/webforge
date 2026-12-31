import { installMenuKeys } from "@webforge/engine";
import { t } from "@webforge/i18n";
import { createRoot } from "react-dom/client";
import { createErrorReporter, installErrorReporting, rootErrorOptions } from "./error-reporting.js";
// Schemas word their problems in the editor's words (2.21).
import "./shell/form-messages.js";
import { markFirstRender, reserveTitleBar } from "./startup.js";
import "./styles.css";
import { setFailureLog, showInDevConsole } from "./log.js";
import { setUsageLog } from "./usage.js";
import { showWindow } from "./window-start.js";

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
await showWindow({
  root,
  api: window.webforge,
  loadEditor: () => import("./editor-start.js"),
  reportError,
});
