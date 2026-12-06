import {
  Button,
  cn,
  isMac,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Toaster,
  TooltipProvider,
} from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import {
  BotIcon,
  CircleAlertIcon,
  FilePlusIcon,
  FolderOpenIcon,
  HardDriveIcon,
  HistoryIcon,
  SparklesIcon,
  WandSparklesIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { shownTheme } from "../../shared/editor-theme.js";
import type { AiApi } from "../../shared/ipc/ai.js";
import type { AppApi } from "../../shared/ipc/app.js";
import type { ClipboardApi } from "../../shared/ipc/clipboard.js";
import type { HelpApi } from "../../shared/ipc/help.js";
import type { McpApi } from "../../shared/ipc/mcp.js";
import type { PrefsApi } from "../../shared/ipc/prefs.js";
import { DEFAULT_PREFERENCES, type Preferences } from "../../shared/ipc/prefs.js";
import type { ProjectApi } from "../../shared/ipc/project.js";
import type { TemplatesApi } from "../../shared/ipc/templates.js";
import type { UpdatesApi } from "../../shared/ipc/updates.js";
import type { AppInfo, RecentSite } from "../../shared/ipc-contract.js";
import { AiAppsCommand } from "../ai-apps/index.js";
import { createSettingsRegistry } from "../editor/settings-registry.js";
import { HelpCommands, openHelpWith } from "../help/index.js";
import { reportFailure } from "../log.js";
import { registerAppSettings, SettingsHost } from "../settings/index.js";
import { AboutDialog } from "../shell/AboutDialog.js";
import { AppMark } from "../shell/AppMark.js";
import {
  CommandRegistryProvider,
  useCommand,
  useCommandRegistry,
} from "../shell/command-context.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { createCommandRegistry, installCommandShortcuts } from "../shell/commands.js";
import { createPreferencesStore } from "../shell/preferences-store.js";
import { ShortcutSheet } from "../shell/ShortcutSheet.js";
import { TitleBar } from "../shell/TitleBar.js";
import { applyTheme, computerDark, onComputerThemeChange } from "../startup.js";
import { watchUpdates } from "../updates/index.js";
import {
  isSiteOpening,
  openSiteWith,
  takeFocusBack,
  useSiteOpening,
  useSiteOpeningShown,
} from "./open-site.js";
import { RecentSites } from "./RecentSites.js";
import { SiteCommands } from "./SiteCommands.js";
import { SiteOpeningNotice } from "./SiteOpeningNotice.js";
import { StartHelp } from "./StartHelp.js";
import { crashNoticeIfUnseen } from "./startup-notices.js";

/** Props of {@link StartScreen}. */
export type StartScreenProps = {
  readonly info: AppInfo;
  /** The person's preferences as the window started, for Settings… (#1016). */
  readonly preferences?: Preferences;
  /** The preload API's site calls; injectable for tests. */
  readonly project?: Pick<
    ProjectApi,
    | "create"
    | "open"
    | "openZip"
    | "listRecent"
    | "openRecent"
    | "pinRecent"
    | "removeRecent"
    | "clearRecent"
  >;
  /** Lists the templates New Site offers; injectable for tests. */
  readonly templates?: Pick<TemplatesApi, "list">;
  /** Answers the main process's save requests, and tells of a crash (#1733); injectable for tests. */
  readonly app?: Pick<
    AppApi,
    "onFlushRequest" | "hasCrashNotice" | "markCrashNoticeSeen" | "openCrashReports"
  >;
  /** Starts the window over with the newly opened site; injectable for tests. */
  readonly restart?: () => void;
  /** Formats times on the Recent list; injectable for tests. */
  readonly locale?: string;
  /** Opens the Help window (5.4b); injectable for tests. */
  readonly help?: Pick<HelpApi, "open">;
  /** AI apps' briefs (4.12a), for New Site's quick start; injectable for tests. */
  readonly ai?: Pick<AiApi, "onBrief">;
  /** The person's preferences, where the quick start asks for the tour (OB-1); injectable for tests. */
  readonly prefs?: Pick<PrefsApi, "get" | "set">;
  /**
   * Webforge's own update (0.5a), whose notice shows here too, and whether this build looks for
   * them by itself, for Settings (#1746); injectable for tests.
   */
  readonly updates?: Pick<UpdatesApi, "status" | "onStatus"> &
    Partial<Pick<UpdatesApi, "automatic">>;
  /** AI apps (F-AI-1), connected from here before any site exists (#1244); injectable for tests. */
  readonly mcp?: McpApi;
  /** Copies AI apps' commands and key (4.9); injectable for tests. */
  readonly clipboard?: Pick<ClipboardApi, "copyText" | "copySecret">;
};

/**
 * The window when no site is open (F-SITE-1, F-SITE-2), as Bootstrap Studio's (LF-10): on the left,
 * start a site (the quick start, QS-4, or New Site's dialog, 2.14a), open one or try an example
 * (PG-3); on the right, the recent sites, searchable, pinned ones first, and a Help tab.
 */
export function StartScreen({
  info,
  preferences,
  project,
  templates,
  app,
  restart,
  locale,
  help,
  ai,
  prefs,
  updates,
  mcp,
  clipboard,
}: StartScreenProps) {
  const [registry] = useState(createCommandRegistry);
  // Unknown until main first answers: neither the welcome nor the list shows before then, so a
  // returning user never sees the first start's welcome flash past (#456 review).
  const [recent, setRecent] = useState<readonly RecentSite[]>();
  // Why something couldn't be done, and whether it was opening a file, which a button offers again.
  const [message, setMessage] = useState<{ readonly text: string; readonly open: boolean }>();
  // Read once: the effects below must not run again just because this component re-renders.
  const [api] = useState(() => project ?? window.webforge.project);

  useEffect(() => installCommandShortcuts(window, registry), [registry]);

  // File › Settings… with the app's own parts (#1016): its look, devices and updates can be set
  // before any site is open. A new appearance shows at once, as in the editor.
  const [settings] = useState(createSettingsRegistry);
  const [preferenceStore] = useState(() =>
    createPreferencesStore(
      { preferences: preferences ?? DEFAULT_PREFERENCES },
      { preferences: (change) => (prefs ?? window.webforge.prefs).set(change) },
    ),
  );
  // Whether this build looks for updates by itself, for Settings › Updates to say (#1746).
  const updatesAutomatic = useRef<boolean>(undefined);
  useEffect(() => {
    (updates ?? window.webforge.updates)
      .automatic?.()
      .then((answer) => {
        updatesAutomatic.current = answer;
      })
      .catch((error: unknown) => reportFailure("settings.updatesAutomatic", error));
  }, [updates]);
  // Its AI apps line too (#1244): an app is connected here, before it's asked for a site (4.12a).
  useEffect(
    () =>
      registerAppSettings(
        settings,
        preferenceStore,
        () => {
          registry.run(COMMAND_IDS.aiApps);
        },
        info.version,
        () => updatesAutomatic.current,
      ),
    [settings, preferenceStore, info.version, registry],
  );
  // The theme chosen in Settings, and the computer's while the person follows it (#1169).
  useEffect(() => {
    const show = () =>
      applyTheme(
        shownTheme(preferenceStore.getState().preferences.theme, computerDark(window)),
        window,
      );
    const stopFollowing = onComputerThemeChange(window, show);
    const stopChoosing = preferenceStore.subscribe((state, before) => {
      if (state.preferences.theme !== before.preferences.theme) show();
    });
    return () => {
      stopFollowing();
      stopChoosing();
    };
  }, [preferenceStore]);

  // Nothing to save here: answer at once, so closing the window never waits for a timeout.
  useEffect(() => (app ?? window.webforge.app).onFlushRequest(async () => undefined), [app]);

  // The notice after a crash (#1733), at once: there's no tour here. Asked once per screen.
  const askedForCrash = useRef(false);
  useEffect(() => {
    if (askedForCrash.current) return;
    askedForCrash.current = true;
    crashNoticeIfUnseen(app ?? window.webforge.app);
  }, [app]);

  // An update ready to install says so here as in the editor (0.5a).
  useEffect(() => watchUpdates(updates ?? window.webforge.updates), [updates]);

  useEffect(() => {
    let current = true;
    api.listRecent().then(
      (sites) => {
        if (current) setRecent(sites);
      },
      // A list that can't be read is an empty one: the welcome says how to start.
      () => {
        if (current) setRecent([]);
      },
    );
    return () => {
      current = false;
    };
  }, [api]);

  // File › Open Recent's commands call it from an effect event, so it may be new on every render.
  const relist = () => {
    api.listRecent().then(setRecent, () => undefined);
  };

  /**
   * Whether a site is opening (#1745), however it was asked for: a card, Open…, the title bar, the
   * File menu, Ctrl+O, Search Commands. While one opens, the screen waits: nothing else opens
   * (`openSiteWith` makes sure of that), the screen is inert, so Esc and a click change nothing,
   * and after a second it says what's opening. Once it has opened the window starts over with it;
   * if it couldn't, the screen is as it was, the focus where it was, with the reason. Closing the
   * window meanwhile closes Webforge as at any other time: the open, in the main process, goes no
   * further. An open can't be stopped: it is a file read that takes a few seconds at most
   * (architecture §10), not the 10 s after which UI rules §9.2 asks for a way to stop.
   */
  const busy = useSiteOpening();
  // Dimmed only once the person has chosen a file, never behind the system's dialog (#1745).
  const shown = useSiteOpeningShown();
  /** The recent site whose card was pressed, while it opens: its card says so. */
  const [opening, setOpening] = useState<string | undefined>(undefined);

  // An open that ended without a site gives the focus back to what had it: the screen was inert, so
  // it couldn't keep it.
  useEffect(() => {
    if (busy) return;
    const from = takeFocusBack();
    if (from instanceof HTMLElement && from.isConnected) from.focus();
  }, [busy]);

  const screen = useRef<HTMLElement>(null);
  /** Whether the focus was on a site that has left the list, and needs a new place (#1745). */
  const lostFocus = useRef(false);
  // A missing site's card leaves the list once it's read again, and the focus with it: it goes to
  // the message's Choose Another File…, or else the search.
  useEffect(() => {
    if (!lostFocus.current || recent === undefined) return;
    lostFocus.current = false;
    const active = document.activeElement;
    if (active !== null && active !== document.body && active.isConnected) return;
    screen.current
      ?.querySelector<HTMLElement>('[role="alert"] button, input[type="search"]')
      ?.focus();
  }, [recent]);

  const run = async (request: () => ReturnType<ProjectApi["open"]>, site?: string) => {
    // A second press while one opens does nothing, its card included.
    if (isSiteOpening()) return;
    setOpening(site);
    let opened = false;
    // `openSiteWith` never throws: a failure comes back as its message, the wait already over, so
    // the message is said outside an inert screen.
    const text = await openSiteWith(
      request,
      () => {
        opened = true;
        (restart ?? (() => window.location.reload()))();
      },
      // Open… shows main's dialog first; a recent site opens at once.
      { choosing: site === undefined },
    );
    // Opened, the window starts over: it stays waiting until then.
    if (opened) return;
    setOpening(undefined);
    setMessage(text === undefined ? undefined : { text, open: true });
    // A site that turned out to be missing has left the list.
    const sites = await api.listRecent().catch(() => recent ?? []);
    lostFocus.current = site !== undefined && !sites.some((each) => each.id === site);
    setRecent(sites);
  };

  /** What the screen says while a site opens: the pressed card's name, or that one is. */
  const openingName = recent?.find((site) => site.id === opening)?.name;

  /** Changes the Recent list with `change`, saying so if it can't, as Open's failures are. */
  const changeList = async (change: () => Promise<unknown>) => {
    try {
      await change();
      setMessage(undefined);
    } catch (error) {
      reportFailure("site.recent", error);
      setMessage({ text: t("site.start.listFailed"), open: false });
    }
    // Main orders the list: pinned sites first.
    setRecent(await api.listRecent().catch(() => recent ?? []));
  };

  return (
    <CommandRegistryProvider registry={registry}>
      <TooltipProvider>
        <div className="flex h-full flex-col bg-background text-foreground">
          <TitleBar
            siteName={t("app.name")}
            // On macOS the menus are the menu bar's (LF-13).
            menuBar={isMac() ? window.webforge.app : undefined}
            searchHelp={(search) => openHelpWith(help ?? window.webforge.help, { search })}
          />
          {/* Not an editing surface: a reading size, larger than the editor's panels (SC-1). */}
          <div className="relative flex min-h-0 flex-1">
            {/* Outside the inert screen, so a screen reader hears it (#1745). On the pressed card
                it's drawn there, so here it's for the screen reader only; otherwise it shows, over
                the dimmed screen at the end of the tabs' row, where it hides nothing. */}
            <SiteOpeningNotice className="absolute top-9 right-10" name={openingName} />
            <main
              ref={screen}
              className="flex min-h-0 flex-1 text-base"
              // While a site opens, nothing else can be pressed (#1745).
              inert={busy}
            >
              <StartActions
                waiting={shown}
                info={info}
                // The welcome's cards are the actions until there are recent sites: never both (#1167).
                actions={recent !== undefined && recent.length > 0}
                onOpen={() => void run(() => api.open())}
              />
              <section
                className={cn(
                  "flex min-w-0 flex-1 flex-col overflow-y-auto px-10 py-10",
                  // Opened from elsewhere than a card, the whole screen waits, dimmed (#1745).
                  shown && opening === undefined && "opacity-60",
                )}
              >
                {/* An earlier message goes while a site opens: the notice could cover its button. */}
                {message === undefined || busy ? null : (
                  <StartMessage
                    message={message.text}
                    {...(message.open ? { onOpen: () => void run(() => api.open()) } : {})}
                  />
                )}
                <Tabs defaultValue="recent" className="flex w-full max-w-5xl flex-col gap-6">
                  <TabsList aria-label={t("site.start.title")} className="h-10 self-start">
                    <TabsTrigger value="recent" className="px-4 text-sm">
                      {t("site.start.recent")}
                    </TabsTrigger>
                    <TabsTrigger value="help" className="px-4 text-sm">
                      {t("site.start.help")}
                    </TabsTrigger>
                  </TabsList>
                  <TabsContent value="recent" className="bg-transparent">
                    {recent === undefined ? null : recent.length === 0 ? (
                      <Welcome info={info} onOpen={() => void run(() => api.open())} />
                    ) : (
                      <RecentSites
                        sites={recent}
                        locale={locale}
                        onOpen={(site) => void run(() => api.openRecent(site.id), site.id)}
                        busy={shown && opening !== undefined}
                        opening={opening}
                        onPin={(site, pinned) =>
                          void changeList(() => api.pinRecent(site.id, pinned))
                        }
                        onRemove={(site) => void changeList(() => api.removeRecent(site.id))}
                      />
                    )}
                  </TabsContent>
                  <TabsContent value="help" className="bg-transparent">
                    <StartHelp />
                  </TabsContent>
                </Tabs>
              </section>
            </main>
          </div>
        </div>
        {/* First, so it heads the Help menu: F1, and the help pages in Search Commands (5.4b). */}
        <HelpCommands help={help ?? window.webforge.help} />
        <SiteCommands
          example
          project={api}
          // File › Open Recent lists what the Recent list shows, and Clear Recent updates it (3.18).
          recent={{ sites: recent, changed: relist }}
          {...(templates === undefined ? {} : { templates })}
          {...(restart === undefined ? {} : { restart })}
          {...(ai === undefined ? {} : { ai })}
          {...(prefs === undefined ? {} : { prefs })}
        />
        <AboutDialog info={info} />
        <AiAppsCommand
          mcp={mcp ?? window.webforge.mcp}
          clipboard={clipboard ?? window.webforge.clipboard}
        />
        <SettingsHost registry={settings} site={false} />
        <ShortcutSheet editor={false} />
        <Toaster theme="dark" />
      </TooltipProvider>
    </CommandRegistryProvider>
  );
}

/**
 * The start screen's actions: larger than the editor's buttons (SC-1). A long name wraps inside its
 * button with room at its ends, as *Choose a Template Yourself…* touched both (#1167).
 */
const ACTION =
  "h-auto min-h-10 justify-start whitespace-normal px-4 py-2 text-left text-base [&_svg:not([class*='size-'])]:size-5";

/**
 * The start screen's left column (LF-10, SC-2): Webforge's mark, name and version, then Start a
 * site (the quick start, QS-4), New Site, Open and, when the app ships an example, Try an Example,
 * once there are recent sites: until then the welcome's cards are those actions (#1167).
 */
function StartActions({
  waiting,
  info,
  actions,
  onOpen,
}: {
  /** Whether a site is opening: the actions wait, dimmed, so they don't look as if they'd work. */
  readonly waiting: boolean;
  readonly info: AppInfo;
  /** Whether the actions show here: not while the welcome's cards do. */
  readonly actions: boolean;
  readonly onOpen: () => void;
}) {
  const registry = useCommandRegistry();
  const example = useCommand(COMMAND_IDS.tryExample);
  return (
    <aside
      className={cn(
        "flex w-80 shrink-0 flex-col gap-3 border-r border-border bg-panel px-8 py-10",
        waiting && "opacity-60",
      )}
    >
      <div className="flex items-center gap-3 pb-6">
        <AppMark />
        <div className="flex flex-col">
          <h1 className="m-0 text-2xl font-semibold">{info.name}</h1>
          <p className="m-0 text-sm text-muted-foreground">
            {t("site.start.version", { version: info.version })}
          </p>
        </div>
      </div>
      <h2 className="m-0 text-base font-medium text-muted-foreground">{t("site.start.title")}</h2>
      {actions ? (
        <>
          <Button
            type="button"
            className={ACTION}
            onClick={() => registry.run(COMMAND_IDS.quickStart)}
          >
            <WandSparklesIcon />
            {t("site.start.quickStart")}
          </Button>
          <Button
            type="button"
            variant="outline"
            className={ACTION}
            onClick={() => registry.run(COMMAND_IDS.newSite)}
          >
            <FilePlusIcon />
            {t("site.start.new")}
          </Button>
          <Button type="button" variant="outline" className={ACTION} onClick={onOpen}>
            <FolderOpenIcon className="text-warning" />
            {t("site.start.open")}
          </Button>
          {example === undefined ? null : (
            <Button
              type="button"
              variant="outline"
              className={ACTION}
              onClick={() => registry.run(example.id)}
            >
              <SparklesIcon />
              {t("site.start.tryExample")}
            </Button>
          )}
        </>
      ) : null}
    </aside>
  );
}

/**
 * Why something couldn't be done, where the person is looking (#1167): above the recent sites, not
 * small under the buttons. A file that couldn't be opened says what to choose, and offers to choose
 * another.
 */
function StartMessage({
  message,
  onOpen,
}: {
  readonly message: string;
  /** Opens the file dialog again, after a file that couldn't be opened. */
  readonly onOpen?: () => void;
}) {
  return (
    <div
      role="alert"
      className="mb-6 flex max-w-5xl flex-wrap items-center gap-3 rounded-lg border border-destructive bg-destructive/10 px-4 py-3"
    >
      <CircleAlertIcon aria-hidden className="size-5 shrink-0 text-destructive-text" />
      <p className="m-0 flex-1">{message}</p>
      {onOpen === undefined ? null : (
        <Button type="button" variant="outline" onClick={onOpen}>
          <FolderOpenIcon className="text-warning" />
          {t("site.start.openAnother")}
        </Button>
      )}
    </div>
  );
}

/** The help page that says what you get with the app (UC-5, #1526). */
const WHAT_YOU_GET = "help.page.what-you-get";

/** The welcome's three points (UC-5, #1526): `pnpm help-check` keeps their words the help's. */
const OFFER = [
  { key: "site.start.offer.files", icon: HardDriveIcon },
  { key: "site.start.offer.kept", icon: HistoryIcon },
  { key: "site.start.offer.ai", icon: BotIcon },
] as const;

/**
 * The first start, with no recent sites yet (SC-3): a welcome, and the ways in, each saying what
 * it does, instead of an empty list.
 */
function Welcome({ info, onOpen }: { readonly info: AppInfo; readonly onOpen: () => void }) {
  const registry = useCommandRegistry();
  const example = useCommand(COMMAND_IDS.tryExample);
  // What you get (UC-5, #1526): its help page, once the help's commands are there.
  const whatYouGet = useCommand(WHAT_YOU_GET);
  const choices = [
    {
      id: "quickStart",
      label: t("site.start.quickStart"),
      description: t("site.start.quickStart.description"),
      icon: <WandSparklesIcon className="size-6 text-primary" />,
      run: () => registry.run(COMMAND_IDS.quickStart),
    },
    ...(example === undefined
      ? []
      : [
          {
            id: "example",
            label: t("site.start.tryExample"),
            description: t("site.start.tryExample.description"),
            icon: <SparklesIcon className="size-6 text-primary" />,
            run: () => registry.run(example.id),
          },
        ]),
    {
      id: "open",
      label: t("site.start.open"),
      description: t("site.start.open.description"),
      icon: <FolderOpenIcon className="size-6 text-warning" />,
      run: onOpen,
    },
  ];
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h2 className="m-0 text-3xl font-semibold">
          {t("site.start.welcome", { name: info.name })}
        </h2>
        <p className="m-0 text-lg text-muted-foreground">{t("site.start.welcomeText")}</p>
      </div>
      {/* What you get (UC-5, #1526), worded as the help page and the README are. */}
      <div className="flex flex-col gap-1">
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm text-muted-foreground">
          {OFFER.map(({ key, icon: Icon }) => (
            <li key={key} className="flex items-start gap-2">
              <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>{t(key)}</span>
            </li>
          ))}
        </ul>
        {whatYouGet === undefined ? null : (
          <Button
            type="button"
            variant="link"
            className="self-start px-0"
            onClick={() => registry.run(whatYouGet.id)}
          >
            {t("site.start.offer.more")}
          </Button>
        )}
      </div>
      <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-3">
        {choices.map((choice) => (
          <li key={choice.id}>
            <button
              type="button"
              className="flex size-full flex-col gap-2 rounded-lg border border-border bg-panel p-5 text-left hover:border-border-strong focus-visible:focus-ring"
              onClick={() => void choice.run()}
            >
              {choice.icon}
              <span className="text-base font-medium">{choice.label}</span>
              <span className="text-sm text-muted-foreground">{choice.description}</span>
            </button>
          </li>
        ))}
      </ul>
      {/* New Site, for people who know what they want (QS-4). */}
      <Button
        type="button"
        variant="link"
        className="self-start px-0 text-base"
        onClick={() => registry.run(COMMAND_IDS.newSite)}
      >
        {t("site.start.new")}
      </Button>
      {/* empty state: a hint in the page's flow, not an empty list */}
      <p className="m-0 text-sm text-muted-foreground">{t("site.start.noRecent")}</p>
    </div>
  );
}
