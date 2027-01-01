import { join, resolve } from "node:path";
import { t } from "@webforge/i18n/main";
import { DEFAULT_PREFERENCES } from "../shared/ipc/prefs.js";
import { updatesEvents } from "../shared/ipc/updates.js";
import { updateChannelFor } from "../shared/update-channel.js";
import { aiFeatures } from "./ai-features.js";
import { appFeatures } from "./app-features.js";
import { AppLifecycle, handleQuitting } from "./app-lifecycle.js";
import { type AppElectron, type AppParts, testDialogAnswer } from "./app-parts.js";
import { appPageUrl } from "./app-scheme.js";
import { claimInstance, helpWindowsFor, prepareRenderers, prepareSession } from "./app-setup.js";
import { createBackupCheck } from "./backup-check.js";
import { createBackupSchedule } from "./backup-schedule.js";
import { createBackups, createKeptCopies } from "./backups.js";
import { createCanvasStyles } from "./canvas-css.js";
import { createElementClipboard, systemClipboard } from "./clipboard.js";
import { createCodeTrust } from "./code-trust.js";
import { createComponentCompiler } from "./component-compiler.js";
import { componentViewFeature } from "./component-view/component-view-feature.js";
import { createKeychainCredentialStore } from "./credential-store.js";
import { createNativeDialogs } from "./dialogs.js";
import { createFlushOnClose } from "./flush-on-close.js";
import { createHandOff, handOffWindow } from "./hand-off.js";
import { editorWindows } from "./hidden-windows.js";
import { logFailure } from "./log.js";
import { createMainWindows } from "./main-window.js";
import { createPictures } from "./media/pictures.js";
import { createMyThemes } from "./my-themes.js";
import { openPreferencesStore } from "./preferences.js";
import { ProjectSession } from "./project-session.js";
import { createRecentSites } from "./recent-sites.js";
import { openOrRecover } from "./recovery.js";
import { isAppUrl } from "./security.js";
import { sendEvent } from "./send-event.js";
import { siteFontsOf } from "./site/site-fonts.js";
import { siteOutput } from "./site/site-output.js";
import { findProjectArgument } from "./site/site-paths.js";
import { createSitePicture } from "./site/site-picture.js";
import { createSiteSwitch, type LeaveAnswer } from "./site/site-switch.js";
import { logStartupTimes, markStartup } from "./startup-timing.js";
import { createTemplatesFeature } from "./templates-ipc.js";
import { createUnsavedQuestion } from "./unsaved-question.js";
import { updatesSupported } from "./updates.js";
import { createUpdates } from "./updates-ipc.js";
import { createWriterThreads } from "./writer-threads.js";

// The app's wiring (R13c): Electron comes in as a parameter, so app.test.ts runs all of it against
// a fake one, and the E2E tests against the real one. The logic lives in the modules it wires.

/**
 * Starts Webforge: everything before "ready" at once, then the window once Electron is ready.
 * Settles once the window is created; a second instance hands its site over and never starts.
 */
export function startApp(electron: AppElectron, parts: AppParts): Promise<void> {
  const { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session } = electron;
  const rendererDir = join(parts.dir, "../renderer");
  const preloadScript = join(parts.dir, "../preload/index.cjs");
  const exportWorkerScript = join(parts.dir, "export-worker.js");
  const componentCompilerScript = join(parts.dir, "component-compiler.js");

  // electron-vite sets ELECTRON_RENDERER_URL to the Vite dev server in development only.
  const devServerUrl = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL;
  // The packaged app's pages come from its own scheme, never `file://` (#652, S5, ADR 0023).
  const appUrl = devServerUrl ?? appPageUrl("index.html");
  // The Help window (5.4b, HP-10): its own page and preload, beside the editor's.
  const helpWindows = helpWindowsFor(
    (options) => new BrowserWindow(options),
    devServerUrl,
    join(parts.dir, "../preload/help.cjs"),
    () => lifecycle.preferences,
    () => electron.nativeTheme.shouldUseDarkColors,
  );
  // The editor's page only: on the dev server Help shares its origin, with calls of its own.
  const isTrustedSender = (senderUrl: string) =>
    isAppUrl(senderUrl, appUrl) && !helpWindows.isHelpPage(senderUrl);

  const primaryInstance = claimInstance(app);
  // Local crash reports first, so even a failing start-up leaves one (F-SITE-7).
  const crashReports = parts.startCrashReports(primaryInstance);
  prepareRenderers(app, protocol, appUrl, process.platform);

  // The editor's window: never the Help window, nor one no one sees (#1561).
  const lifecycle = new AppLifecycle(() => editorWindows(BrowserWindow, helpWindows));

  // Rolling backups of the open site (F-SITE-6), the way back from a damaged file (1.7).
  const backups = createBackups({ root: join(app.getPath("userData"), "backups") });
  const backupSchedule = createBackupSchedule(backups);
  // The start screen's Recent list (F-SITE-2, 1.8).
  const recentSites = createRecentSites({ dir: app.getPath("userData") });
  // My themes (2.23): the person's own themes, for every site on this computer.
  const myThemes = createMyThemes({ dir: app.getPath("userData") });
  // The code each site's owner trusts (#649): only that goes into a build.
  const codeTrust = createCodeTrust({ dir: app.getPath("userData") });
  /** How many of Webforge's own versions each site keeps: the person's choice (P3). */
  const versionsKept = () =>
    lifecycle.preferences?.get().versionsKept ?? DEFAULT_PREFERENCES.versionsKept;
  // Publish passwords, keys and tokens (#666, 4.4a), encrypted with the OS's keychain (Windows
  // DPAPI, macOS Keychain): never in a site file. safeStorage is asked as each one is used.
  const credentials = createKeychainCredentialStore(app.getPath("userData"), electron.safeStorage);
  // The copy kept of a site before an update changes its format, and saving it (#1525, UC-2).
  const keptCopies = createKeptCopies(backups, app.getVersion(), () => lifecycle.mainWindow());
  // Makes added pictures a site can't use into ones it can, in a hidden window (#2861).
  const pictures = createPictures({
    electron,
    pageScript: join(parts.dir, "../preload/picture-view.cjs"),
    mayStart: () => !lifecycle.quitting && lifecycle.mainWindow() !== undefined,
    reportCrash: (exitCode) => crashReports.reportWorkerExit("picture-view", exitCode),
  });
  // Sites' files are read and written in threads of their own: the open one's, and one for each
  // site's ZIP or version opened as a new site (ADR 0013, ADR 0029).
  const { writer, siteReaders } = createWriterThreads(parts, crashReports);
  const projectSession = new ProjectSession(
    {},
    {
      writer,
      pictures,
      // The site as it was before each day's first change, in Version History (F-SITE-4, 4.6).
      dailyVersion: { kept: versionsKept },
      beforeFormatChange: keptCopies.beforeFormatChange,
    },
  );

  // Pictures of the open site for the Recent list (#1175), drawn off screen as a version's are
  // (#2129): `output` is made below, before any site can be left.
  const sitePicture = createSitePicture({
    pictureOf: (sessionId, site, page, signal) => output.pictureOf(sessionId, site, page, signal),
    isCurrent: (sessionId) => projectSession.site(sessionId).staleReason() === undefined,
  });
  // Asked before changes that can't be saved are lost, wherever that would happen (#3018).
  const askUnsaved = createUnsavedQuestion({
    lifecycle,
    dialog,
    siteFile: () => projectSession.current()?.fileName,
  });
  // Saves the renderer's last changes before its window closes (P2).
  const flushOnClose = createFlushOnClose({
    beforeSave: () => siteReaders.stopReadingVersions(),
    // The flush has just run; take the site's picture for the Recent list before the window goes.
    beforeClose: () => siteSwitch.takePicture(),
    askUnsaved,
    onKept: () => lifecycle.keepRunning(),
    onClosed: () => {
      if (lifecycle.quitting) app.quit();
    },
  });
  /** The renderer saves its last changes (`app:flush`). */
  const requestFlush = flushOnClose.requestFrom(() => lifecycle.mainWindow());
  // Before another site replaces the open one: save it, and take its picture for Recent.
  const siteSwitch = createSiteSwitch({
    currentPath: () => projectSession.currentPath(),
    readers: siteReaders,
    requestFlush,
    askUnsaved,
    capture: async (signal) => sitePicture.capture(lifecycle.mainWindow(), signal),
    recent: recentSites,
    tellWindow: (event) => sendEvent(lifecycle.mainWindow(), event),
    pageReplaced: (result) => handOff.answered(result),
  });
  const checkBackups = createBackupCheck(siteReaders);
  const openSite = (path: string, left: LeaveAnswer) =>
    openOrRecover(projectSession, path, {
      backups,
      check: checkBackups,
      dialogs: parts.recoveryDialogs(),
      saveAgain: () => siteSwitch.switches.saveAgain(left),
    });

  // Sites handed over while Webforge runs: saved, then replaced in the same window (1.8).
  const handOff = createHandOff({
    currentPath: () => projectSession.currentPath(),
    leaveSite: () => siteSwitch.leaveSite(),
    queue: siteSwitch.switches.queue,
    open: openSite,
    chooseSite: () => dialogs.project.chooseProjectToOpen(),
    ...handOffWindow({ lifecycle, openWindow: (prefs) => mainWindows.open(prefs), dialog }),
  });

  const dialogs = createNativeDialogs({
    dialog,
    focusedWindow: () => BrowserWindow.getFocusedWindow(),
    testAnswer: testDialogAnswer,
  });

  const fonts = siteFontsOf({ app, net: electron.net });

  // Copied elements, their images' bytes kept in the user's data while copied (1.25, R13d).
  const elementClipboard = createElementClipboard(
    systemClipboard(electron),
    join(app.getPath("userData"), "clipboard"),
  );
  // The editor's window (#985).
  const mainWindows = createMainWindows({
    electron,
    platform: process.platform,
    preload: preloadScript,
    appUrl,
    helpWindows,
    installFlush: (window) => flushOnClose.install(window),
    // Something copied in another app replaces the copied elements: their images go (R13d).
    onFocus: () => void elementClipboard.forgetIfReplaced(),
    // The computer's light or dark setting, for a person who follows it (#1169).
    computerDark: () => electron.nativeTheme.shouldUseDarkColors,
    onComputerThemeChange: (listener) => electron.nativeTheme.on("updated", listener),
  });
  // The templates New Site offers (2.14a), outside app.asar.
  const templates = createTemplatesFeature(
    app.isPackaged
      ? join(process.resourcesPath, "templates")
      : join(app.getAppPath(), "out", "templates"),
  );

  // Every worker's crash becomes a local report (R3).
  const forkWorker = (serviceName: string) =>
    crashReports.watchWorker(electron.utilityProcess.fork(exportWorkerScript, [], { serviceName }));
  // The site's own components are compiled in a process of their own (6.22), started by the first
  // one that needs it: the hidden view that draws them will ask (C3, #2161).
  const componentCompiler = createComponentCompiler(
    (serviceName) => electron.utilityProcess.fork(componentCompilerScript, [], { serviceName }),
    (exitCode) => crashReports.reportWorkerExit("component-compiler", exitCode),
  );
  // And drawn, in a hidden view (6.23), which goes with the site and with the window: for the
  // canvas, and for what is built of the site (C5, #2163).
  const componentView = componentViewFeature({
    electron,
    session: projectSession,
    window: () => lifecycle.mainWindow(),
    trust: codeTrust,
    compiler: componentCompiler,
    mayStart: () => !lifecycle.quitting && lifecycle.mainWindow() !== undefined,
    pageScript: join(parts.dir, "../preload/component-view.cjs"),
    reportCrash: (exitCode) => crashReports.reportWorkerExit("component-view", exitCode),
    checkTried: (job) => canvasStyles.checkTried(job),
    chooseFile: dialogs.components.chooseComponentFile,
  });
  // The site's preview, export and publishing (#985).
  const output = siteOutput({
    session: projectSession,
    codeTrust,
    fonts,
    dialogs,
    credentials,
    forkWorker,
    electron,
    packaged: app.isPackaged,
    mainWindow: () => lifecycle.mainWindow(),
    versionsKept,
    flush: requestFlush,
    drawOwn: componentView.draw,
  });
  // The canvas compiles its site CSS, and lists the classes the site supports (#276), in one
  // long-lived worker (1.12), started when first needed, or as the window opens with a site (#894).
  const canvasStyles = createCanvasStyles(
    () => forkWorker("Webforge canvas styles"),
    undefined,
    fonts.downloadedFamiliesOf,
  );
  // Webforge's own updates (0.5a), started once the window has opened, in a build that has them.
  const updates = createUpdates({
    supported: updatesSupported(app.isPackaged, process.platform),
    load: parts.updater,
    channel: () => updateChannelFor(lifecycle.preferences?.get().updateChannel, app.getVersion()),
    onStatus: (status) => sendEvent(lifecycle.mainWindow(), updatesEvents.status, status),
    quitting: () => lifecycle.quitting,
  });
  // Version History (4.6), AI apps (4.8, 4.9) and the assistant (6.9a), on AI apps' tools.
  const ai = aiFeatures({
    session: projectSession,
    dialogs: dialogs.project,
    pictureOf: output.pictureOf,
    versionsKept,
    ...siteSwitch.switches,
    flush: requestFlush,
    userData: app.getPath("userData"),
    packaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appPath: app.getAppPath(),
    info: { name: t("app.name"), version: app.getVersion() },
    window: () => lifecycle.mainWindow(),
    site: projectSession,
    credentials,
    templates: () => templates.briefTemplates(),
    shell: () => electron.shell,
    electron: () => electron,
  });
  // The app's features (A12), in their order (`app-features.ts`, #2365).
  const features = appFeatures({
    electron,
    parts,
    devServerUrl,
    lifecycle,
    primaryInstance,
    mainWindows,
    sitePicture,
    flushOnClose,
    projectSession,
    backups,
    checkBackups,
    backupSchedule,
    keptCopies,
    recentSites,
    myThemes,
    codeTrust,
    fonts,
    templates,
    output,
    canvasStyles,
    componentCompiler,
    componentView,
    pictures: pictures.feature,
    updates,
    ai,
    dialogs,
    siteSwitch,
    siteReaders,
    helpWindows,
    crashReports,
    elementClipboard,
    forkWorker,
    requestFlush,
  });
  // Each hears of sites, and of the editor's page, in the features' order (#2682).
  for (const { feature } of features) {
    if (feature.site !== undefined) projectSession.listen(feature.site);
    if (feature.page !== undefined) mainWindows.listen(feature.page);
  }
  mainWindows.listen(siteSwitch.page);

  async function start(): Promise<void> {
    await app.whenReady();
    markStartup("ready");
    prepareSession({
      menu: Menu,
      platform: process.platform,
      development: devServerUrl !== undefined,
      session: session.defaultSession,
      rendererDir,
      fonts,
    });
    // Read before any feature is registered: the preferences' own feature registers from them.
    const preferences = await openPreferencesStore(
      join(app.getPath("userData"), "preferences.json"),
    );
    lifecycle.preferences = preferences;
    for (const { feature } of features) feature.register?.(ipcMain, isTrustedSender);
    markStartup("ipc-registered");
    // A site double-clicked in Explorer arrives as a command-line argument (P1).
    const projectToOpen = lifecycle.projectFromFinder ?? findProjectArgument(process.argv);
    const opened = projectToOpen === undefined ? undefined : await openSite(projectToOpen, "go");
    if (opened !== undefined) markStartup("site-opened");
    mainWindows.open(preferences);
    if (opened?.status === "failed") handOff.failedAtLaunch(lifecycle.mainWindow(), opened.reason);
    // The start-up's stages, in a perf build (#891).
    logStartupTimes(import.meta.env.MODE);
    // What waited for the window: the canvas's styles with a site open, a check for an update.
    for (const { feature } of features) feature.started?.();

    // macOS: a click on the Dock icon while no window is open. Webforge quits when its window
    // closes (spec/02 §1), so that is only between the last window closing and the app quitting.
    app.on("activate", () => {
      if (lifecycle.mainWindow() === undefined) mainWindows.open(preferences);
    });
  }

  // No top-level await in the entry point: Electron emits "ready" only after the ESM entry module
  // has finished evaluating. A second instance never starts: it is quitting.
  const started = primaryInstance ? start() : new Promise<void>(() => undefined);
  started.catch((error: unknown) => {
    logFailure("Webforge failed to start", error);
    app.exit(1);
  });

  // Before "ready" (#2204): on macOS, AppKit has begun finishing the app's launch, so a "ready"
  // that never comes can be told from a launch that never got that far. Electron emits it once.
  app.on("will-finish-launching", () => markStartup("will-finish-launching"));

  // A site double-clicked in Finder (P1): an event, maybe before "ready"; later, a hand-off.
  app.on("open-file", (event, path) => {
    event.preventDefault();
    if (app.isReady()) {
      void started.then(() => handOff.open(path));
    } else {
      lifecycle.projectFromFinder = path;
    }
  });

  app.on("second-instance", (_event, argv, workingDirectory) => {
    const path = findProjectArgument(argv);
    // A path typed in a terminal is relative to where that launch ran, not to this process.
    void started.then(() =>
      handOff.open(path === undefined ? undefined : resolve(workingDirectory, path)),
    );
  });

  // Quitting: each feature's work before the site closes, the site closed, each feature's last
  // work, then a downloaded update's installer.
  handleQuitting({
    app,
    lifecycle,
    primaryInstance,
    session: projectSession,
    features,
    install: () => updates.service()?.installOnQuit(),
  });

  return started;
}
