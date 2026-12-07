import { toast, useEditorLevel } from "@webforge/editor-ui";
import {
  type CanvasEngine,
  createPuckEngine,
  type HistoryCommand,
  installHistoryKeys,
  type ViewOptions,
} from "@webforge/engine";
import { t } from "@webforge/i18n";
import type { ThemeTokens } from "@webforge/model";
import { darkGroundsOf } from "@webforge/themes";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { shallow } from "zustand/shallow";
import type { CustomDevice } from "../../shared/ipc/prefs.js";
import type { WebforgeApi } from "../../shared/webforge-api.js";
import { createSectionPreviews } from "../add/index.js";
import { BusinessDraftHost } from "../assistant/BusinessDraftHost.js";
import { RewriteHost } from "../assistant/RewriteHost.js";
import { CanvasElementMenu } from "../element-menu/CanvasElementMenu.js";
import { createErrorReporter, type ReportError } from "../error-reporting.js";
import { RichTextLinkHost } from "../links/RichTextLinkHost.js";
import { SharedSectionNameDialog } from "../shared-sections/SharedSectionCommands.js";
import { CanvasErrorBoundary } from "../shell/CanvasErrorBoundary.js";
import { widthOf } from "../shell/canvas-size.js";
import { type CanvasView, connectCanvasView } from "../shell/canvas-view.js";
import { useCommandRegistry } from "../shell/command-context.js";
import { installCommandShortcuts } from "../shell/commands.js";
import {
  dropHeld,
  historyCommandMindingQuestions,
  type SiteWideConfirm,
} from "../shell/confirm-site-wide.js";
import { useContextualToolbars } from "../shell/contextual-toolbar-context.js";
import { usePanelRegistry } from "../shell/panel-context.js";
import {
  createPreferencesStore,
  type EditorPreferences,
  type PreferencesStore,
  usePreferences,
} from "../shell/preferences-store.js";
import { REGION_ATTRIBUTE } from "../shell/regions.js";
import { siteSession } from "../storage/index.js";
import { type Area, connectAreas, type EditorContext, type EditorDialogs } from "./areas.js";
import { CanvasBreadcrumbs } from "./CanvasBreadcrumbs.js";
import { CanvasCover } from "./CanvasCover.js";
import { CanvasResizeHandles } from "./CanvasResizeHandles.js";
import type { CanvasPointerHost } from "./canvas-pointer.js";
import { isDialogText } from "./dialog-keys.js";
import { disposers } from "./disposers.js";
import { canvasPreviews, createPreviewStore } from "./edit-previews.js";
import {
  connectEngine,
  currentPage,
  type EditorSession,
  runHistoryCommand,
} from "./editor-session.js";
import { createEngineHost } from "./engine-host.js";
import { GripPicker } from "./GripPicker.js";
import { createImagePickRequests } from "./image-picks.js";
import type { Layer } from "./layers.js";
import type { OwnThemes } from "./own-themes.js";
import { SharedRegionBanner } from "./SharedRegionBanner.js";
import { confirmSharedRemovals } from "./shared-confirmations.js";
import { canvasLayout } from "./shared-layout.js";
import { type SharedSectionNaming, sharedSection } from "./shared-sections.js";
import type { CompileCanvasCss } from "./site-css.js";
import { homePageDocument, SitePictureStage } from "./site-picture.js";
import { installUndoToasts } from "./undo-toasts.js";
import { useUi } from "./use-document.js";

/** Props of {@link Editor}. */
export type EditorProps = {
  readonly session: EditorSession;
  /**
   * The main process, through the preload API (#668): the window's, given to the areas. Tests and
   * stories give a fake (`fakePreloadApi()`, `storyPreloadApi()`).
   */
  readonly api: WebforgeApi;
  /**
   * The areas it registers around its canvas, in order (2.20, B1): `EDITOR_AREAS` from the
   * composition root, `renderer/areas.ts`.
   */
  readonly areas: readonly Area<EditorContext>[];
  /** Creates the canvas engine; injectable for tests. */
  readonly createEngine?: () => CanvasEngine;
  /** Compiles the site CSS for the canvas; injectable for tests. Defaults to `api`'s. */
  readonly compileCss?: CompileCanvasCss;
  /**
   * Reports an error in the canvas as a local crash report (R3); injectable for tests. Defaults to
   * `api`'s.
   */
  readonly reportError?: ReportError;
  /**
   * The person's preferences and the editor mode (R9): Design or Content (M3, 1.10), which the
   * engine locks the layout in; Simple or Advanced (F-ED-11), which adds the Edit panel's Advanced
   * tab; the View menu's options and the person's own devices (F-ED-25); the Add panel's
   * favourites and recently used items (F-ED-26). The defaults, in Design mode, unless given.
   */
  readonly preferences?: PreferencesStore;
  /**
   * At the breadcrumb line's right end: the selected element's own toolbar (SP-4, UI5b), which
   * the window gives, as it holds the toolbars.
   */
  readonly breadcrumbsEnd?: ReactNode;
  /** The canvas toolbar's zoom and size readout (1.15), kept in step with the engine. */
  readonly canvasView?: CanvasView;
  /** What the window's panels point at on the canvas (SP-8, SP-10), shown on the engine. */
  readonly canvasPointer?: CanvasPointerHost;
  /**
   * Asks before what changes more than the page shown (D7): deleting or cutting an element of the
   * shared Header or Footer. Undo and Redo wait while it asks. Without it, they happen at once.
   */
  readonly siteWide?: Pick<
    SiteWideConfirm,
    | "confirmSiteWide"
    | "current"
    | "busy"
    | "afterChange"
    | "setBeforeSiteWideAction"
    | "beforeUnaskedChange"
  >;
  /** My themes (2.23), the window's, for its areas: see {@link EditorContext}. */
  readonly ownThemes?: OwnThemes | undefined;
};

/** The View menu's options as the canvas takes them (F-ED-25), but for the editor's level. */
const viewOptionsOf = ({
  preferences: { canvas },
}: EditorPreferences): Omit<ViewOptions, "advanced"> => ({
  outlines: canvas.showOutlines,
  spacingOnHover: canvas.spacingOnHover,
  elementNames: canvas.elementNames,
  extraBottomSpace: canvas.extraBottomSpace,
});

/**
 * The canvas frame's edge handles on `session`'s device view and `view`'s zoom: a width dragged or
 * typed with the arrows becomes the view's width, as the toolbar's width field does (U6).
 */
function CanvasEdges({
  session,
  view,
  container,
  devices,
}: {
  readonly session: EditorSession;
  readonly view: CanvasView;
  readonly container: RefObject<HTMLElement | null>;
  readonly devices: readonly CustomDevice[];
}) {
  const viewport = useUi(session, (ui) => ui.viewport);
  const zoom = useSyncExternalStore(view.subscribe, () => view.getState().size?.zoom ?? 1);
  // Desktop fills the canvas (PH2-18): its width is the one the canvas reports.
  const shown = useSyncExternalStore(view.subscribe, () => view.getState().size?.width);
  return (
    <CanvasResizeHandles
      container={container}
      width={widthOf(viewport, shown)}
      zoom={zoom}
      devices={devices}
      onChange={(next) => session.setViewport(next)}
    />
  );
}

/**
 * The site editor around one {@link EditorSession}: the canvas, and the areas it registers around
 * it (`EDITOR_AREAS`), Undo and Redo, Undo History and the Edit panel first (#668).
 */
export function Editor({
  session,
  api,
  areas,
  createEngine = createPuckEngine,
  compileCss: givenCompileCss,
  reportError: givenReportError,
  preferences: givenPreferences,
  breadcrumbsEnd,
  canvasView,
  canvasPointer,
  siteWide,
  ownThemes,
}: EditorProps) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const compileCss = useMemo<CompileCanvasCss>(
    () => givenCompileCss ?? ((request) => api.canvas.compileCss(request)),
    [givenCompileCss, api],
  );
  const reportError = useMemo(
    () =>
      givenReportError ?? createErrorReporter((kind, error) => api.app.reportError(kind, error)),
    [givenReportError, api],
  );
  const [engine, setEngine] = useState<CanvasEngine | null>(null);
  // The home page as the export draws it, for the site's picture in the Recent list (#1175).
  const drawHomePage = useMemo(
    () => async () =>
      engine === null
        ? undefined
        : homePageDocument(session.history.document.getState(), engine, compileCss),
    [engine, session, compileCss],
  );
  const [defaultPreferences] = useState(() => createPreferencesStore());
  const preferences = givenPreferences ?? defaultPreferences;
  const mode = usePreferences(preferences, (state) => state.mode);
  const devices = usePreferences(preferences, (state) => state.preferences.canvas.devices);
  const viewOptions = usePreferences(preferences, viewOptionsOf, shallow);
  // The grips name a side's px in Advanced mode, "Custom" in Simple (C4a, #1830).
  const advanced = useEditorLevel() === "advanced";
  /** The edit-only previews the user turned on (UX-26), for this window. */
  const [editPreviews] = useState(() => createPreviewStore());
  // The sections' larger previews in the Add panel (UX-10), drawn with the site's theme. Made once
  // for the editor's session, so the drawings they keep outlive the areas registering again.
  const [sectionPreviews] = useState(() =>
    createSectionPreviews({
      library: session.library,
      theme: () => session.history.document.getState().theme,
      sharedSection: (id) => sharedSection(session.history.document.getState(), id)?.section,
      compileCss,
      subscribe: (listener) => session.history.document.subscribe(listener),
    }),
  );
  // The canvas engine as the areas see it, while one is mounted (2.20, B1).
  const [host] = useState(createEngineHost);
  const panels = usePanelRegistry();
  const toolbars = useContextualToolbars();
  // *Edit* on an image (F-ED-25) opens the Edit panel's image picker: the panel shows, and the
  // field opens it once it is drawn.
  const [imagePicks] = useState(createImagePickRequests);
  // The layer whose name the rename dialog asks for (F2, or the element menu's Rename).
  const [renaming, setRenaming] = useState<Layer | null>(null);
  const pickImageRef = useRef((nodeId: string) => {
    panels.show("edit");
    imagePicks.request(nodeId);
  });
  const { history } = session;
  const registry = useCommandRegistry();
  // The shared-section name the dialog asks for (saving or renaming one), while it is open.
  const [naming, setNaming] = useState<SharedSectionNaming | null>(null);
  // What an area's commands open: the dialogs above, and the Edit panel's image picker.
  const [dialogs] = useState<EditorDialogs>(() => ({
    nameSharedSection: setNaming,
    rename: setRenaming,
    pickImage: (nodeId) => pickImageRef.current(nodeId),
  }));
  useEffect(() => {
    const container = canvasRef.current;
    if (container === null) {
      return;
    }
    // The mode as the canvas mounts: a site opened in Content mode is never unlocked for a moment.
    const mountMode = preferences.getState().mode;
    // A fresh element per mount, so React's StrictMode remount never reuses an unmounting root.
    const element = document.createElement("div");
    element.className = "editor__canvas-root";
    container.append(element);

    const engine = createEngine();
    const site = history.document.getState();
    // Before mounting, so the canvas is drawn with them once, not drawn again for them.
    engine.setPreviews(canvasPreviews(editPreviews.getState(), session.ui.getState().viewport));
    engine.setLooks(site.theme.looks);
    engine.setDarkGrounds(darkGroundsOf(site.theme));
    engine.mount(element, {
      library: session.library,
      theme: site.theme,
      // An error in the canvas stays there, and becomes a local crash report (R3).
      errorBoundary: CanvasErrorBoundary,
      onError: (error, caught) => reportError(caught ? "render-error" : "uncaught-error", error),
    });
    if (mountMode !== "design") {
      engine.setMode(mountMode);
    }
    const page = currentPage(session);
    if (page !== undefined) {
      engine.loadPage(page.doc, canvasLayout(site, page.id), site.sharedSections);
    }
    const connection = connectEngine(
      siteWide === undefined ? engine : confirmSharedRemovals(engine, session, siteWide),
      session,
    );
    setEngine(engine);
    // Undo or Redo held for a change's version (#1344), dropped as the editor closes.
    const held = new Set<() => void>();
    // One handler for the whole window (U4); the engine reports keys pressed inside its iframe.
    const removeKeys = installHistoryKeys(
      window,
      (command) => {
        const run = (pressed: HistoryCommand) => {
          connection.flush();
          return runHistoryCommand(session, pressed);
        };
        // Nothing changes while a question about the whole site waits for its answer (D7), and
        // Esc goes to the dialog; Undo pressed as the answered change waits for its version (4.6)
        // comes once it's made (#1344).
        return siteWide === undefined
          ? run(command)
          : historyCommandMindingQuestions(siteWide, command, run, held);
      },
      // Ctrl/Cmd+Z in a dialog's text undoes the text, not a step of the site behind it (#421
      // review); elsewhere in a dialog it is the site's.
      { ignore: (event) => isDialogText(event.target) },
    );
    // The areas' connections to the canvas, and their commands on it (2.20, B1).
    const detach = host.attach({ engine, connection });
    let removeFrameShortcuts: (() => void) | undefined;
    const stopFrameWindow = engine.onFrameWindow((frameWindow) => {
      removeFrameShortcuts?.();
      removeFrameShortcuts =
        frameWindow === null ? undefined : installCommandShortcuts(frameWindow, registry);
    });

    return () => {
      setEngine(null);
      stopFrameWindow();
      removeFrameShortcuts?.();
      detach();
      removeKeys();
      // An Undo held for a change's version has no editor to run in any more.
      dropHeld(held);
      connection.disconnect();
      engine.destroy();
      element.remove();
    };
  }, [
    session,
    history,
    createEngine,
    reportError,
    registry,
    siteWide,
    preferences,
    editPreviews,
    host,
  ]);

  // Each kind's look from the theme (3.12, CT-1): the canvas draws again only when they change.
  useEffect(() => {
    if (engine === null) return;
    const show = () => engine.setLooks(history.document.getState().theme.looks);
    show();
    return history.document.subscribe(show);
  }, [engine, history]);

  // The theme's dark colours, where the Header shows the logo for dark backgrounds (HH-2): worked
  // out again only when the theme changes, and drawn again only when they do.
  useEffect(() => {
    if (engine === null) return;
    let theme: ThemeTokens | undefined;
    const show = () => {
      const next = history.document.getState().theme;
      if (next === theme) return;
      theme = next;
      engine.setDarkGrounds(darkGroundsOf(next));
    };
    show();
    return history.document.subscribe(show);
  }, [engine, history]);

  // The View menu's options (F-ED-25): view state, never an undo step (U6).
  useEffect(() => {
    engine?.setViewOptions({ ...viewOptions, advanced });
  }, [engine, viewOptions, advanced]);

  // The edit-only previews (UX-26), at the canvas's width: view state too, never in the export.
  // Followed outside React, so a view change doesn't draw the editor again; the engine draws the
  // page again only when what it previews changes.
  useEffect(() => {
    if (engine === null) return;
    const show = () =>
      engine.setPreviews(canvasPreviews(editPreviews.getState(), session.ui.getState().viewport));
    show();
    const stopChoices = editPreviews.subscribe(show);
    const stopViewport = session.ui.subscribe(show);
    return disposers(stopViewport, stopChoices).dispose;
  }, [engine, editPreviews, session]);

  useEffect(() => {
    engine?.setMode(mode);
  }, [engine, mode]);

  useEffect(
    () =>
      engine === null || canvasView === undefined
        ? undefined
        : connectCanvasView(engine, canvasView, {
            // The same changes the session shows the engine (`engine.setViewport`).
            onViewport: (listener) =>
              session.ui.subscribe((state, previous) => {
                if (state.viewport !== previous.viewport) listener();
              }),
          }),
    [engine, canvasView, session],
  );
  useEffect(
    () => (engine === null ? undefined : canvasPointer?.connect(engine)),
    [engine, canvasPointer],
  );

  // "Deleted Heading · Undo" after each delete (D4, 1.11).
  useEffect(
    () =>
      installUndoToasts(
        session,
        { show: (message, options) => toast(message, options), dismiss: (id) => toast.dismiss(id) },
        () => host.flush(),
      ),
    [session, host],
  );

  // The areas' panels, commands, toolbars and connections to the canvas (2.20, B1), in the order
  // of the composition root's list. Each follows the mode itself, through the preferences.
  useEffect(
    () =>
      connectAreas(areas, {
        api,
        session,
        commands: registry,
        panels,
        toolbars,
        preferences,
        engine: host,
        ...(siteWide === undefined ? {} : { siteWide }),
        ownThemes,
        compileCss,
        sectionPreviews,
        editPreviews,
        dialogs,
        imagePicks,
      }),
    [
      api,
      areas,
      session,
      registry,
      panels,
      toolbars,
      preferences,
      host,
      siteWide,
      ownThemes,
      compileCss,
      sectionPreviews,
      editPreviews,
      dialogs,
      imagePicks,
    ],
  );

  return (
    <div className="editor">
      <CanvasBreadcrumbs session={session} engine={engine} end={breadcrumbsEnd} />
      <SharedRegionBanner session={session} />
      <RichTextLinkHost session={session} engine={engine} />
      <SitePictureStage app={api.app} draw={drawHomePage} />
      <RewriteHost
        session={session}
        engine={engine}
        api={api.assistant}
        sessionId={siteSession()}
      />
      <BusinessDraftHost
        session={session}
        api={api.assistant}
        takeAbout={api.project.takeBusinessAbout}
        sessionId={siteSession()}
      />
      <SharedSectionNameDialog session={session} naming={naming} onClose={() => setNaming(null)} />
      <CanvasElementMenu
        engine={engine}
        session={session}
        renaming={renaming}
        onRenamingChange={setRenaming}
      />
      {/* A spacing grip's sizes, from a click or Enter on it (#1830). */}
      <GripPicker engine={engine} session={session} flush={() => host.flush()} />
      <div className="editor__stage">
        <section
          className="editor__canvas"
          aria-label={t("editor.canvas")}
          {...{ [REGION_ATTRIBUTE]: "" }}
          ref={canvasRef}
        />
        <CanvasCover engine={engine} />
        {canvasView !== undefined && (
          <CanvasEdges
            session={session}
            view={canvasView}
            container={canvasRef}
            devices={devices}
          />
        )}
      </div>
    </div>
  );
}
