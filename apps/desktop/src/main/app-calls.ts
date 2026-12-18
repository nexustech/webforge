import { dirname } from "node:path";
import { t } from "@webforge/i18n/main";
import type { App, BrowserWindow, Menu, Session, Shell, WebContents } from "electron";
import { appChannels, appEvents } from "../shared/ipc/app.js";
import type { AppFeature, CallsFeature } from "./app-feature.js";
import { applicationMenu, runMenuCommand } from "./app-menu.js";
import { reportFeature } from "./diagnostics/report-ipc.js";
import type { ReportCalls } from "./diagnostics/report-problem.js";
import { failureLogFeature } from "./failure-ipc.js";
import { guidesFeature } from "./guides.js";
import { helpFeature } from "./help-ipc.js";
import type { HelpWindows } from "./help-window.js";
import { registerDomain } from "./ipc.js";
import { licenceFiles, licencesFeature } from "./licences.js";
import { sendEvent } from "./send-event.js";
import { spellCheckFeature } from "./spellcheck.js";

/** What the app's own calls work with (#985). */
export type AppCallsDeps = {
  readonly app: Pick<
    App,
    "getVersion" | "isPackaged" | "getAppPath" | "getPreferredSystemLanguages"
  >;
  readonly menu: Pick<typeof Menu, "setApplicationMenu" | "buildFromTemplate">;
  readonly focusedWindow: () => BrowserWindow | null;
  /** Looked up when Electron is ready: the default session is made then. */
  readonly session: () => Session;
  /** Looked up as each is called: the E2E tests stand in for the browser and the file manager. */
  readonly shell: () => Pick<Shell, "openExternal" | "openPath">;
  readonly platform: NodeJS.Platform;
  /** Run from the dev server, whose menu has reload and the developer tools. */
  readonly development: boolean;
  readonly helpWindows: HelpWindows;
  /** The editor's window, which runs a menu's commands, and Report a Problem's screenshot takes. */
  readonly mainWindow: () =>
    | { readonly webContents: Pick<WebContents, "send" | "capturePage"> }
    | undefined;
  /** Local crash reports: Help → Open Crash Reports Folder, and the renderer's errors (R3). */
  readonly crashReports: { registerHandlers: NonNullable<AppFeature["register"]> };
  /** Help › Report a Problem (OL-10): its screenshot's Save dialog. */
  readonly reportDialogs: { chooseScreenshotToSave(): Promise<string | undefined> };
};

/**
 * The app's own calls, whichever site is open (#985): its name and version, the macOS menu bar,
 * spell check, the renderer's failures and crashes, guides, Help, and the open-source licences.
 */
export function appCallsFeature(deps: AppCallsDeps): AppFeature {
  return {
    register(ipc, isTrustedSender) {
      registerDomain(
        ipc,
        isTrustedSender,
        { getInfo: appChannels.getInfo, setNativeMenus: appChannels.setNativeMenus },
        {
          getInfo: () => ({
            name: t("app.name"),
            version: deps.app.getVersion(),
          }),
          // On macOS the editor's menus are the menu bar's (LF-13): rebuilt as its commands change.
          setNativeMenus: (menus) => {
            if (deps.platform !== "darwin") return;
            const template = applicationMenu(deps.platform, deps.development, {
              menus,
              // Undo and Redo, whose keys the menu bar takes, act on the Help window when it's
              // in front.
              run: (id) =>
                runMenuCommand(id, {
                  focused: deps.focusedWindow,
                  isOther: (window) => deps.helpWindows.is(window),
                  runInEditor: (command) =>
                    sendEvent(deps.mainWindow(), appEvents.runCommand, command),
                }),
            });
            deps.menu.setApplicationMenu(
              template === null ? null : deps.menu.buildFromTemplate(template),
            );
          },
        },
      );
      deps.crashReports.registerHandlers(ipc, isTrustedSender);
      const openExternal = (url: string) => deps.shell().openExternal(url);
      // Help › Report a Problem (OL-10): opened in the browser or mail app; nothing sent from here.
      // Its code is loaded when first used, never with main at start-up (#892).
      let report: Promise<ReportCalls> | undefined;
      // Calls only (`CallsFeature`): what this registers is all any of them does.
      const parts: readonly CallsFeature[] = [
        spellCheckFeature({
          session: deps.session(),
          platform: deps.platform,
          systemLanguages: deps.app.getPreferredSystemLanguages(),
        }),
        // The log's clock is `Date.now`, its own default.
        failureLogFeature({}),
        guidesFeature({ openExternal }),
        // Help → Open-Source Licences (5.3): the build's notices, and Chromium's own.
        licencesFeature({
          files: licenceFiles({
            packaged: deps.app.isPackaged,
            platform: deps.platform,
            appPath: deps.app.getAppPath(),
            resourcesPath: process.resourcesPath,
            execDir: dirname(process.execPath),
          }),
          openPath: (path) => deps.shell().openPath(path),
        }),
        helpFeature({ help: deps.helpWindows, openExternal }),
        reportFeature({
          calls: () => {
            report ??= import("./diagnostics/report-problem.js").then((loaded) =>
              loaded.createReportCalls({
                ...loaded.reportParts(deps.mainWindow, deps.reportDialogs),
                version: deps.app.getVersion(),
                email: loaded.REPORT_EMAIL,
                openExternal,
              }),
            );
            return report;
          },
        }),
      ];
      for (const part of parts) part.register(ipc, isTrustedSender);
    },
  };
}
