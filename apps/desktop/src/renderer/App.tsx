import {
  EditorLevelProvider,
  isMac,
  type ResizableLayout,
  Toaster,
  TooltipProvider,
  toast,
} from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { siteLibrary } from "@webforge/site-components";
import { PanelBottomIcon, PanelLeftIcon, PanelRightIcon } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { shownTheme } from "../shared/editor-theme.js";
import type { AppInfo, Preferences, SiteUiState } from "../shared/ipc-contract.js";
import { starterSite } from "../shared/starter-site.js";
import type { WebforgeApi } from "../shared/webforge-api.js";
import { AiAppsStatus } from "./ai-apps/AiAppsStatus.js";
import { EDITOR_AREAS, WINDOW_AREAS } from "./areas.js";
import { connectAreas, type WindowContext } from "./editor/areas.js";
import { createCanvasPointer } from "./editor/canvas-pointer.js";
import { Editor, type EditorProps } from "./editor/Editor.js";
import { createEditorSession, type EditorSession } from "./editor/editor-session.js";
import { createOwnThemes } from "./editor/own-themes.js";
import { createSettingsRegistry } from "./editor/settings-registry.js";
import { useDocument } from "./editor/use-document.js";
import { HelpCommands, HelpProvider, openHelpWith } from "./help/index.js";
import { reportFailure } from "./log.js";
import { SettingsHost } from "./settings/SettingsHost.js";
import { AboutDialog } from "./shell/AboutDialog.js";
import { AdvancedModeMark } from "./shell/AdvancedModeMark.js";
import { CanvasToolbarHost } from "./shell/CanvasToolbarHost.js";
import { CommandButton } from "./shell/CommandButton.js";
import { createCanvasView } from "./shell/canvas-view.js";
import { CommandRegistryProvider } from "./shell/command-context.js";
import { COMMAND_IDS } from "./shell/command-ids.js";
import { createCommandRegistry, installCommandShortcuts } from "./shell/commands.js";
import {
  createSiteWideConfirm,
  pauseCommandsWhileAsking,
  SiteWideConfirmDialog,
} from "./shell/confirm-site-wide.js";
import { ContextualToolbarsProvider } from "./shell/contextual-toolbar-context.js";
import { createContextualToolbars } from "./shell/contextual-toolbars.js";
import { DiagnosticsWindow } from "./shell/Diagnostics.js";
import { SelectedElementToolbar } from "./shell/ElementToolbarRow.js";
import { ModeToggle } from "./shell/ModeToggle.js";
import { OpenSourceLicences } from "./shell/OpenSourceLicences.js";
import { PanelsMenu } from "./shell/PanelsMenu.js";
import { PanelRegistryProvider } from "./shell/panel-context.js";
import { createPanelRegistry } from "./shell/panels.js";
import { createPreferencesStore, usePreferences } from "./shell/preferences-store.js";
import { ReportProblem } from "./shell/ReportProblem.js";
import { ShellLayout } from "./shell/ShellLayout.js";
import { ShortcutSheet } from "./shell/ShortcutSheet.js";
import { TitleBar } from "./shell/TitleBar.js";
import { UndoStepsMenu } from "./shell/UndoStepsMenu.js";
import { createWindowDialogs, WindowDialogs } from "./shell/window-dialogs.js";
import { SiteCommands } from "./start/SiteCommands.js";
import { SiteOpeningNotice } from "./start/SiteOpeningNotice.js";
import { applyTheme, computerDark, onComputerThemeChange } from "./startup.js";
import { AutosaveStatus } from "./storage/AutosaveStatus.js";
import type { LoadedSite } from "./storage/load-site.js";
import { siteSession } from "./storage/site-session.js";

/** Props of {@link App}. */
export type AppProps = {
  readonly info: AppInfo;
  /** The person's preferences as main loaded them. */
  readonly preferences: Preferences;
  /**
   * The main process, through the preload API (#668): the areas' only way to it. Defaults to
   * `window.webforge`; tests give `fakePreloadApi()`. Fixed for the window's life: its areas
   * register once.
   */
  readonly api?: WebforgeApi;
  /** Creates the canvas engine; injectable for tests. */
  readonly createEngine?: EditorProps["createEngine"];
  /** The site read from the open site file at start-up (1.6); the starter site otherwise. */
  readonly loaded?: LoadedSite;
  /** The open site's editor state (Design or Content mode) as main loaded it; none for no site. */
  readonly uiState?: SiteUiState | null;
};

/** The perf check's hooks (ADR 0007), loaded only in perf builds. */
const installPerf = (session: EditorSession) => {
  void import("./perf/perf-hooks.js").then((perf) => perf.installPerfHooks(session));
};

/** Root component of the editor window: the title bar over the panel layout and canvas. */
export function App({
  info,
  preferences: initialPreferences,
  api: givenApi,
  createEngine,
  loaded,
  uiState,
}: AppProps) {
  const [api] = useState(() => givenApi ?? window.webforge);
  const [session] = useState(() => createEditorSession(siteLibrary, loaded?.site ?? starterSite()));
  const [registry] = useState(createCommandRegistry);
  const [panels] = useState(createPanelRegistry);
  const [toolbars] = useState(createContextualToolbars);
  const [canvasView] = useState(createCanvasView);
  const [canvasPointer] = useState(createCanvasPointer);
  const [settings] = useState(createSettingsRegistry);
  const [windowDialogs] = useState(createWindowDialogs);
  // Actions that change more than the page shown ask first (D7); one dialog for the window.
  const [siteWide] = useState(createSiteWideConfirm);
  // My themes (2.23): one list for the window, which the theme and the colour fields both change.
  const [ownThemes] = useState(() =>
    createOwnThemes(() => api.themes, { notify: (message) => toast.error(message) }),
  );
  // The person's preferences, and Design or Content mode (M3) remembered with the open site (R9).
  const [preferences] = useState(() =>
    createPreferencesStore(
      { preferences: initialPreferences, mode: uiState?.editorMode ?? "design" },
      {
        preferences: (change) => api.prefs.set(change),
        mode: (editorMode) => api.project.setUiState(siteSession(), { editorMode }),
      },
    ),
  );
  const mode = usePreferences(preferences, (state) => state.mode);
  const choice = usePreferences(preferences, (state) => state.preferences.theme);
  // The computer's light or dark setting, followed as it changes for "Same as my computer" (#1169).
  const dark = useSyncExternalStore(
    (listener) => onComputerThemeChange(window, listener),
    () => computerDark(window),
  );
  const theme = shownTheme(choice, dark);
  const editorLevel = usePreferences(preferences, (state) => state.preferences.editorLevel);
  const panelLayout = usePreferences(preferences, (state) => state.preferences.panelLayout);
  const siteName = useDocument(session, (site) => site.settings.general.name);
  const siteLanguage = useDocument(session, (site) => site.settings.general.language);
  // The window's title names the open site (#1016): "Rosa's Bakery - {appName}", in the taskbar
  // and the window switcher; the app's own name again once it closes.
  useEffect(() => {
    document.title =
      siteName.trim() === "" ? t("app.name") : t("app.windowTitle", { site: siteName });
    return () => {
      document.title = t("app.name");
    };
  }, [siteName]);
  // Spelling is checked in the site's language, including after Site Settings changes it (1.22).
  useEffect(() => {
    api.app.setSpellCheckLanguage(siteLanguage).catch((error: unknown) => {
      reportFailure("spellcheck.language", error);
    });
  }, [api, siteLanguage]);

  useEffect(() => {
    applyTheme(theme, window);
  }, [theme]);

  useEffect(() => installCommandShortcuts(window, registry), [registry]);
  useEffect(() => pauseCommandsWhileAsking(siteWide, registry), [siteWide, registry]);
  // The window's areas (2.20, B1): the Site and Layers panels, Go to page, Open Crash Reports,
  // the View menu's zoom and device views, and Export, after the shell's own commands. Their
  // context is made once, so they register once; they reach main through its `api` (#668).
  const [windowContext] = useState<Omit<WindowContext, "use">>(() => ({
    api,
    session,
    commands: registry,
    panels,
    preferences,
    siteWide,
    canvasView,
    canvasPointer,
    settings,
    appVersion: info.version,
    siteUiState: uiState ?? undefined,
    windowDialogs,
    ownThemes,
  }));
  useEffect(() => connectAreas(WINDOW_AREAS, windowContext), [windowContext]);

  // View → Use Light/Dark Appearance (the editor's look, not the site's theme), labelled for the theme shown; it reads that when it runs.
  useEffect(
    () =>
      registry.register({
        id: COMMAND_IDS.theme,
        label: theme === "dark" ? t("command.lightAppearance") : t("command.darkAppearance"),
        menu: "view",
        // The other of the two shown, chosen: a person following the computer leaves it (#1169).
        run: () => {
          const shown = shownTheme(preferences.getState().preferences.theme, computerDark(window));
          preferences.change({ theme: shown === "dark" ? "light" : "dark" });
        },
      }),
    [registry, preferences, theme],
  );

  // View → Switch to Design/Content Mode, and Use Simple/Advanced Mode (T2: per person).
  useEffect(
    () =>
      registry.register({
        id: COMMAND_IDS.editorMode,
        label: mode === "design" ? t("command.contentMode") : t("command.designMode"),
        menu: "view",
        run: () =>
          preferences.changeMode(preferences.getState().mode === "design" ? "content" : "design"),
      }),
    [registry, preferences, mode],
  );
  useEffect(
    () =>
      registry.register({
        id: COMMAND_IDS.editorLevel,
        label: editorLevel === "simple" ? t("command.advancedMode") : t("command.simpleMode"),
        menu: "view",
        run: () => {
          const shown = preferences.getState().preferences.editorLevel;
          preferences.change({ editorLevel: shown === "simple" ? "advanced" : "simple" });
        },
      }),
    [registry, preferences, editorLevel],
  );

  useEffect(() => {
    // Vite replaces MODE at build time, so normal builds drop this branch and the module with it.
    if (import.meta.env.MODE === "perf") installPerf(session);
  }, [session]);

  const rememberLayout = (groupId: string, layout: ResizableLayout) =>
    preferences.change({
      panelLayout: { ...preferences.getState().preferences.panelLayout, [groupId]: layout },
    });

  return (
    <CommandRegistryProvider registry={registry}>
      {/* The **?** buttons in its panels and dialogs open the Help window (5.4b). */}
      <HelpProvider open={(target) => openHelpWith(api.help, target)}>
        <PanelRegistryProvider registry={panels}>
          <ContextualToolbarsProvider registry={toolbars}>
            <TooltipProvider>
              {/* The editor's level, for every panel and dialog's fields (F-ED-11). */}
              <EditorLevelProvider level={editorLevel}>
                <div className="flex h-full flex-col">
                  <TitleBar
                    siteName={siteName}
                    // On macOS the menus are the menu bar's (LF-13).
                    menuBar={isMac() ? api.app : undefined}
                    searchHelp={(search) => openHelpWith(api.help, { search })}
                    saveStatus={<AutosaveStatus session={session} loaded={loaded} api={api} />}
                    aiStatus={
                      <AiAppsStatus mcp={api.mcp} onOpen={() => registry.run(COMMAND_IDS.aiApps)} />
                    }
                    undoSteps={
                      <UndoStepsMenu
                        state={session.history.state}
                        undoTo={(entryId) => session.undoTo(entryId)}
                      />
                    }
                    tools={
                      <>
                        <ModeToggle
                          mode={mode}
                          onModeChange={(next) => preferences.changeMode(next)}
                        />
                        {/* Advanced mode's mark while it's on, beside the other mode (UR-9). */}
                        <AdvancedModeMark />
                        <div className="mx-1 h-5 w-px bg-border" aria-hidden />
                        {/* One Panels menu while the title bar is narrow (#1195). Written out in
                          full: Tailwind finds its classes in the source as they are. */}
                        <div className="hidden @min-[960px]/title-bar:contents">
                          <CommandButton
                            commandId={COMMAND_IDS.toggleLeftPanels}
                            icon={<PanelLeftIcon />}
                          />
                          <CommandButton
                            commandId={COMMAND_IDS.toggleDrawer}
                            icon={<PanelBottomIcon />}
                          />
                          <CommandButton
                            commandId={COMMAND_IDS.toggleRightPanels}
                            icon={<PanelRightIcon />}
                          />
                        </div>
                        {/* Hidden as a whole: its tooltip's wrapper, not only its button, so no
                          empty item takes a gap in a wide title bar. */}
                        <div className="contents @min-[960px]/title-bar:hidden">
                          <PanelsMenu />
                        </div>
                        <div className="mx-1 h-5 w-px bg-border" aria-hidden />
                      </>
                    }
                  />
                  <main className="min-h-0 flex-1">
                    <ShellLayout
                      layout={panelLayout}
                      onLayoutChange={rememberLayout}
                      editorLevel={editorLevel}
                      center={
                        <div className="flex h-full flex-col">
                          <CanvasToolbarHost
                            session={session}
                            view={canvasView}
                            preferences={preferences}
                          />
                          <div className="min-h-0 flex-1">
                            <Editor
                              session={session}
                              api={api}
                              areas={EDITOR_AREAS}
                              {...(createEngine === undefined ? {} : { createEngine })}
                              preferences={preferences}
                              breadcrumbsEnd={
                                <SelectedElementToolbar
                                  session={session}
                                  preferences={preferences}
                                />
                              }
                              siteWide={siteWide}
                              ownThemes={ownThemes}
                              canvasView={canvasView}
                              canvasPointer={canvasPointer}
                            />
                          </div>
                        </div>
                      }
                    />
                  </main>
                </div>
                <HelpCommands help={api.help} />
                <ReportProblem
                  api={api.app}
                  copyText={(text) => api.clipboard.copyText(text)}
                  preferences={preferences}
                />
                <DiagnosticsWindow api={api.app} />
                <AboutDialog info={info} />
                <OpenSourceLicences licences={api.app} />
                <ShortcutSheet />
                <SiteCommands
                  project={api.project}
                  templates={api.templates}
                  ai={api.ai}
                  // Content mode refuses an AI app's brief for a new site (4.12a, §5.10).
                  refuseBrief={() => preferences.getState().mode === "content"}
                />
                {/* While another site opens, from File › Open or the like, a second does nothing:
                  this says why, after the one delay (#1745). */}
                <SiteOpeningNotice className="fixed top-14 left-1/2 -translate-x-1/2" />
                <SettingsHost registry={settings} />
                <WindowDialogs registry={windowDialogs} />
                <SiteWideConfirmDialog confirm={siteWide} />
                <Toaster theme={theme} />
              </EditorLevelProvider>
            </TooltipProvider>
          </ContextualToolbarsProvider>
        </PanelRegistryProvider>
      </HelpProvider>
    </CommandRegistryProvider>
  );
}
