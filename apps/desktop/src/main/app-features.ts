import { mediaEvents } from "../shared/ipc/media.js";
import { updateChannelFor } from "../shared/update-channel.js";
import type { aiFeatures } from "./ai-features.js";
import { appCallsFeature } from "./app-calls.js";
import type { AppFeature, NamedFeature } from "./app-feature.js";
import type { AppLifecycle } from "./app-lifecycle.js";
import type { AppElectron, AppParts } from "./app-parts.js";
import type { helpWindowsFor } from "./app-setup.js";
import type { BackupCheck } from "./backup-check.js";
import type { createBackupSchedule } from "./backup-schedule.js";
import type { createBackups, createKeptCopies } from "./backups.js";
import { canvasStylesFeature, type createCanvasStyles } from "./canvas-css.js";
import { type createElementClipboard, elementClipboardFeature } from "./clipboard.js";
import type { createCodeTrust } from "./code-trust.js";
import { type ComponentCompiler, componentCompilerFeature } from "./component-compiler.js";
import type { componentViewFeature } from "./component-view/component-view-feature.js";
import type { createNativeDialogs } from "./dialogs.js";
import type { createFlushOnClose, RequestFlush } from "./flush-on-close.js";
import { createImports } from "./imports-under-way.js";
import type { createMainWindows } from "./main-window.js";
import { mediaFeature } from "./media/media-feature.js";
import type { createMyThemes } from "./my-themes.js";
import { computerCountry } from "./new-site.js";
import { preferencesFeature } from "./preferences.js";
import type { ProjectSession } from "./project-session.js";
import { type createRecentSites, recentSitesFeature } from "./recent-sites.js";
import { sendEvent } from "./send-event.js";
import { siteCallsFeature } from "./site/site-calls.js";
import type { siteFontsOf } from "./site/site-fonts.js";
import type { siteOutput } from "./site/site-output.js";
import type { createSitePicture } from "./site/site-picture.js";
import type { SiteReaders } from "./site/site-readers.js";
import type { createSiteSwitch } from "./site/site-switch.js";
import type { createTemplatesFeature } from "./templates-ipc.js";
import { myThemesFeature } from "./themes-ipc.js";
import { codeTrustFeature } from "./trust-ipc.js";
import type { createUpdates } from "./updates-ipc.js";
import { usageFeatureFor } from "./usage/usage-feature.js";

// The app's features (A12), apart from `startApp` (#2365): a domain added here, by hand or by
// `pnpm scaffold ipc-domain`, leaves `app.ts` the size it is.

/** What `startApp` has made that its features are built from. */
export type AppFeatureParts = {
  readonly electron: AppElectron;
  readonly parts: Pick<AppParts, "recoveryDialogs">;
  readonly devServerUrl: string | undefined;
  readonly lifecycle: AppLifecycle;
  /** Whether this launch holds the single-instance lock: a second launch only quits. */
  readonly primaryInstance: boolean;
  readonly mainWindows: ReturnType<typeof createMainWindows>;
  readonly sitePicture: ReturnType<typeof createSitePicture>;
  readonly flushOnClose: ReturnType<typeof createFlushOnClose>;
  readonly projectSession: ProjectSession;
  readonly backups: ReturnType<typeof createBackups>;
  readonly checkBackups: BackupCheck;
  readonly backupSchedule: ReturnType<typeof createBackupSchedule>;
  readonly keptCopies: ReturnType<typeof createKeptCopies>;
  readonly recentSites: ReturnType<typeof createRecentSites>;
  readonly myThemes: ReturnType<typeof createMyThemes>;
  readonly codeTrust: ReturnType<typeof createCodeTrust>;
  readonly fonts: ReturnType<typeof siteFontsOf>;
  readonly templates: ReturnType<typeof createTemplatesFeature>;
  readonly output: ReturnType<typeof siteOutput>;
  readonly canvasStyles: ReturnType<typeof createCanvasStyles>;
  readonly componentCompiler: ComponentCompiler;
  /** What draws the site's own components, in a hidden view (6.23). */
  readonly componentView: ReturnType<typeof componentViewFeature>;
  /** What makes added pictures usable, in a hidden window (#2861). */
  readonly pictures: AppFeature;
  readonly updates: ReturnType<typeof createUpdates>;
  readonly ai: ReturnType<typeof aiFeatures>;
  readonly dialogs: ReturnType<typeof createNativeDialogs>;
  readonly siteSwitch: ReturnType<typeof createSiteSwitch>;
  /** What reads a site's ZIP or a version to open as a new site, off main (#2751). */
  readonly siteReaders: SiteReaders;
  readonly helpWindows: ReturnType<typeof helpWindowsFor>;
  readonly crashReports: ReturnType<AppParts["startCrashReports"]>;
  readonly elementClipboard: ReturnType<typeof createElementClipboard>;
  /** Starts a utility process of the export worker's script, its crash a local report (R3). */
  readonly forkWorker: Parameters<typeof siteOutput>[0]["forkWorker"];
  /** The renderer saves its last changes (`app:flush`). */
  readonly requestFlush: RequestFlush;
};

/**
 * The order the features are registered, told as sites open, are saved and close, and started in
 * (A12). Each site event goes to them in this order, synchronously. As Webforge quits, their work
 * before the site closes (`closing`) runs in this order too (#2003): the clipboard is cleared,
 * then AI apps' server stops taking requests, then the site closes. A feature added goes last,
 * unless its `closing` must run before another's, as the clipboard's does. The preferences and the
 * window's two calls are first only because that's where `startApp` registered them before #2003;
 * nothing needs them there. The first four are told of no site, so going first moves no site
 * event.
 */
export const APP_FEATURE_ORDER = [
  "preferences",
  "sitePicture",
  "flushOnClose",
  "elementClipboard",
  "backups",
  "recentSites",
  "myThemes",
  "fonts",
  "templates",
  "export",
  "preview",
  "codeTrust",
  "destinations",
  "publish",
  "media",
  "canvasStyles",
  "updates",
  "versions",
  "aiApps",
  "assistant",
  "appCalls",
  "siteCalls",
  "publishCalls",
  "netlify",
  "usage",
  "componentCompiler",
  "componentView",
  "pictures",
  "siteReaders",
] as const;

/** One of the app's features, by its place in {@link APP_FEATURE_ORDER}. */
type AppFeatureName = (typeof APP_FEATURE_ORDER)[number];

/**
 * The app's features (A12), in {@link APP_FEATURE_ORDER}, each with its name there: each is told
 * as sites open, are saved and close (a hand-off's included), registered once Electron is ready,
 * given its work before the site closes as Webforge quits, and its last work before it exits.
 */
export function appFeatures(featureParts: AppFeatureParts): readonly NamedFeature[] {
  const {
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
    pictures,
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
  } = featureParts;
  const { app, BrowserWindow, Menu, session } = electron;
  // Files being added to Media, chosen, dropped or pasted: its Cancel stops any (#2861).
  const imports = createImports((operationId, progress) =>
    sendEvent(lifecycle.mainWindow(), mediaEvents.importProgress, operationId, progress),
  );
  const byName: { readonly [Name in AppFeatureName]: AppFeature } = {
    // The person's preferences: read before the window opens, and the windows follow them.
    preferences: preferencesFeature({
      preferences: () => lifecycle.preferences,
      follow: (initial) => mainWindows.follow(initial),
      // The person chose an update channel in Settings (5.2).
      onChange: (next) =>
        updates.service()?.setChannel(updateChannelFor(next.updateChannel, app.getVersion())),
    }),
    // Pictures of the open site for the Recent list (#1175), and the renderer's last save (P2).
    sitePicture,
    flushOnClose,
    // As Webforge quits, before the site closes: copied elements' images go (R13d).
    elementClipboard: elementClipboardFeature(elementClipboard, primaryInstance),
    // Rolling backups of the open site: as it opens, then every 30 minutes it was edited.
    backups: { site: backupSchedule },
    recentSites: recentSitesFeature(recentSites, projectSession),
    myThemes: myThemesFeature({ themes: myThemes }),
    fonts: fonts,
    templates: templates,
    export: output.export,
    preview: output.preview,
    codeTrust: codeTrustFeature({ trust: codeTrust, session: projectSession }),
    destinations: output.destinations,
    publish: output.publish,
    // Media's images and imports (1.16).
    media: mediaFeature({
      startWorker: () => forkWorker("Webforge thumbnails"),
      session: projectSession,
      dialogs: dialogs.media,
      protocol: () => session.defaultSession.protocol,
      whenFree: () => output.export.runner.whenIdle(),
      imports,
    }),
    canvasStyles: canvasStylesFeature({
      styles: canvasStyles,
      hasSite: () => projectSession.current() !== null,
    }),
    // Webforge's own updates (0.5a): their state for the window. Quitting installs one, last.
    updates: updates,
    versions: ai.versions,
    aiApps: ai.aiApps,
    assistant: ai.assistant,
    // Its name and version, the macOS menu bar, spell check, failures, guides, Help and licences.
    appCalls: appCallsFeature({
      app,
      menu: Menu,
      focusedWindow: () => BrowserWindow.getFocusedWindow(),
      session: () => session.defaultSession,
      shell: () => electron.shell,
      platform: process.platform,
      development: devServerUrl !== undefined,
      helpWindows,
      mainWindow: () => lifecycle.mainWindow(),
      crashReports,
      reportDialogs: dialogs.report,
    }),
    // Opening and closing sites, the Recent list, copy and paste, bundled files, imported posts.
    siteCalls: siteCallsFeature({
      session: projectSession,
      dialogs: dialogs.project,
      options: {
        recovery: { backups, check: checkBackups, dialogs: parts.recoveryDialogs },
        recent: recentSites,
        ...siteSwitch.switches,
        template: templates.template,
        country: () => computerCountry(app),
        flush: requestFlush,
        keptCopies,
      },
      net: electron.net,
      packaged: app.isPackaged,
      clipboard: elementClipboard,
      imports,
      writeText: (text) => electron.clipboard.writeText(text),
      choosePostFiles: dialogs.posts.choosePostFiles,
    }),
    publishCalls: output.publishCalls,
    netlify: output.netlify,
    usage: usageFeatureFor({ electron, crashReports, dialogs, lifecycle }),
    // The site's own components, compiled (6.22): forgotten as it closes.
    componentCompiler: componentCompilerFeature(componentCompiler),
    // And drawn, in a hidden view (6.23), which goes with the site and with the window.
    componentView,
    pictures,
    // As Webforge quits, a site still being read or made stops, and leaves no file (#2751).
    siteReaders: { closing: () => siteReaders.closing() },
  };
  return APP_FEATURE_ORDER.map((name) => ({ name, feature: byName[name] }));
}
