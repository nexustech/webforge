import { mkdirSync } from "node:fs";
import { release } from "node:os";
import { join } from "node:path";
import { app, crashReporter, type IpcMain, shell } from "electron";
import { appChannels } from "../../shared/ipc/app.js";
import { sealedContents } from "../hidden-windows.js";
import { registerDomain } from "../ipc.js";
import { openedPath } from "../opened-path.js";
import { COMPONENT_COMPILER, COMPONENT_TYPE_CHECK } from "../text-process.js";
import { installCrashHandlers } from "./crash-handlers.js";
import { createCrashReports } from "./crash-reports.js";

// Electron wiring only: reports, redaction and the handlers live in crash-reports.ts and
// crash-handlers.ts and are unit-tested.

/**
 * Starts local crash reporting (F-SITE-7, architecture §9) as early as possible: crashReporter for
 * native crashes, handlers for uncaught errors and processes that went away, all writing to
 * `userData/crash-reports`. Nothing is ever uploaded. Only the `primary` instance tidies the
 * folder at start-up: a second launch, about to hand over and quit, leaves it to the first.
 */
export function startCrashReports(primary: boolean) {
  const reports = createCrashReports({ dir: join(app.getPath("userData"), "crash-reports") });
  // Old reports go, and any a crash left as `.tmp` are named or removed.
  if (primary) reports.prune();
  const handlers = installCrashHandlers(
    { process, app, crashReporter },
    reports,
    {
      appVersion: app.getVersion(),
      versions: {
        electron: process.versions.electron ?? "",
        chrome: process.versions.chrome ?? "",
        node: process.versions.node,
      },
      os: { platform: process.platform, arch: process.arch, release: release() },
      appPath: app.getAppPath(),
      privatePaths: [app.getPath("home"), app.getPath("userData"), app.getPath("temp")],
      memory: () => process.memoryUsage(),
    },
    // An uncaught exception leaves the main process in an unknown state; the report is written.
    () => app.exit(1),
    [COMPONENT_COMPILER, COMPONENT_TYPE_CHECK],
    sealedContents.is,
  );

  const openFolder = () =>
    openedPath(async (dir) => {
      mkdirSync(dir, { recursive: true });
      return shell.openPath(dir);
    }, reports.dir);

  return {
    /**
     * Registers Help → Open Crash Reports Folder's IPC call, the window's crash notice (#1733),
     * and the renderer's reports of its errors (R3): the window went on, so they don't count as
     * Webforge closing.
     */
    registerHandlers(ipc: Pick<IpcMain, "handle">, isTrustedSender: (url: string) => boolean) {
      registerDomain(
        ipc,
        isTrustedSender,
        {
          openCrashReports: appChannels.openCrashReports,
          hasCrashNotice: appChannels.hasCrashNotice,
          markCrashNoticeSeen: appChannels.markCrashNoticeSeen,
          reportError: appChannels.reportError,
        },
        {
          openCrashReports: openFolder,
          // The window's notice after a crash (#1733): told only once it has shown, so a window
          // that starts over before then leaves it for the next.
          hasCrashNotice: () => reports.hasUnseen(),
          markCrashNoticeSeen: () => {
            reports.markSeen();
          },
          reportError: (kind, error) => {
            handlers.report({ process: "renderer", kind, error, fatal: false });
          },
        },
      );
    },
    /** How many crash reports the folder holds, for the usage summary (5.40). */
    count: () => reports.count(),
    /** The newest reports, for Diagnostics' Save Report… (5.41, BD-2). */
    newest: (most: number) => reports.newest(most),
    /** See `CrashReporting.watchWorker`: a worker's crash becomes a local report (R3). */
    watchWorker: handlers.watchWorker,
    /** See `CrashReporting.reportThread`: a worker thread's crash becomes a local report (R3). */
    reportThread: handlers.reportThread,
    /** See `CrashReporting.reportWorkerExit`: the component compiler's and the type check's, while idle (6.22, #2167). */
    reportWorkerExit: handlers.reportWorkerExit,
  };
}
