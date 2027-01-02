import { toast, useEditorLevel, watchMovingKeys, whenOffToasts } from "@webforge/editor-ui";
import {
  type CanvasEngine,
  createPuckEngine,
  type HistoryCommand,
  installHistoryKeys,
  type ViewOptions,
} from "@webforge/engine";
import { t } from "@webforge/i18n";
import type { ThemeTokens } from "@webforge/model";
import { darkGroundsOf, isStriped } from "@webforge/themes";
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
import { createErrorReporter, type ReportError } from "../error-reporting.js";
import { canvasErrorBoundary } from "../shell/CanvasErrorBoundary.js";
import { widthOf } from "../shell/canvas-size.js";
import type { CanvasView as CanvasViewStore } from "../shell/canvas-view.js";
import { useCommandRegistry } from "../shell/command-context.js";
import { installCommandShortcuts } from "../shell/commands.js";
import { dropHeld, historyCommandMindingQuestions } from "../shell/confirm-site-wide.js";
import { useContextualToolbars } from "../shell/contextual-toolbar-context.js";
import { usePanelRegistry } from "../shell/panel-context.js";
import {
  type EditorPreferences,
  type PreferencesStore,
  usePreferences,
} from "../shell/preferences-store.js";
import { REGION_ATTRIBUTE } from "../shell/regions.js";
import {
  type Area,
  connectAreas,
  type EditorContext,
  type EditorDialogs,
  type WindowContext,
} from "./areas.js";
import { CanvasBreadcrumbs } from "./CanvasBreadcrumbs.js";
import { CanvasCover } from "./CanvasCover.js";
import { CanvasResizeHandles } from "./CanvasResizeHandles.js";
import { isDialogText, undoReachesSite } from "./dialog-keys.js";
import { disposers } from "./disposers.js";
import { canvasPreviews, createPreviewStore } from "./edit-previews.js";
import { createEditorOverlays, EditorOverlays } from "./editor-overlays.js";
import {
  connectEngine,
  currentPage,
  type EditorSession,
  runHistoryCommand,
} from "./editor-session.js";
import { createEngineHost } from "./engine-host.js";
import { createErrorRetry } from "./error-retry.js";
import { GripPicker } from "./GripPicker.js";
import { createImagePickRequests } from "./image-picks.js";
import { installStepNotices } from "./lost-links-notice.js";
import { SharedRegionBanner } from "./SharedRegionBanner.js";
import type { Services } from "./services.js";
import { confirmSharedRemovals } from "./shared-confirmations.js";
import { canvasLayout } from "./shared-layout.js";
import type { CompileCanvasCss } from "./site-css.js";
import { useUi } from "./use-document.js";
import {
  CanvasStylesStatus,
  CanvasView,
  EDITOR_SERVICES,
  OwnDrawings,
  SiteWide,
} from "./window-services.js";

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
  /**
   * Reports an error in the canvas as a local crash report (R3); injectable for tests. Defaults to
   * `api`'s.
   */
  readonly reportError?: ReportError;
  /**
   * The person's preferences and the editor mode (R9): Design or Content (M3, 1.10), which the
   * engine locks the layout in; Simple or Advanced (F-ED-11), which adds the Edit panel's Advanced
   * tab; the View menu's options and the person's own devices (F-ED-25); the Add panel's
   * favourites and recently used items (F-ED-26).
   */
  readonly preferences: PreferencesStore;
  /**
   * At the breadcrumb line's right end: the selected element's own toolbar (SP-4, UI5b), which
   * the window gives, as it holds the toolbars.
   */
  readonly breadcrumbsEnd?: ReactNode;
  /**
   * The services the window made for its areas and the editor's (#984, #2006), which the editor
   * uses itself too: the canvas toolbar's readout (`CanvasView`), kept in step with the engine;
   * what the panels point at on the canvas (`CanvasPointer`); and the question before what changes
   * more than the page shown (`SiteWide`, D7), which deleting or cutting an element of the shared
   * Header or Footer asks, and which Undo and Redo wait for.
   */
  readonly services: Services<WindowContext>;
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
  readonly view: CanvasViewStore;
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
  reportError: givenReportError,
  preferences,
  breadcrumbsEnd,
  services,
}: EditorProps) {
  const use = services.forArea(EDITOR_SERVICES);
  const siteWide = use(SiteWide);
  const canvasView = use(CanvasView);
  const stylesStatus = use(CanvasStylesStatus);
  const drawings = use(OwnDrawings);
  const canvasRef = useRef<HTMLDivElement>(null);
  const compileCss = useMemo<CompileCanvasCss>(
    // One way to compile the site's CSS, `api`'s, for the canvas, its areas and the Add panel's
    // previews alike: a test fakes `api` (#2006).
    () => (request) => api.canvas.compileCss(request),
    [api],
  );
  const reportError = useMemo(
    () =>
      givenReportError ?? createErrorReporter((kind, error) => api.app.reportError(kind, error)),
    [givenReportError, api],
  );
  const [engine, setEngine] = useState<CanvasEngine | null>(null);
  const mode = usePreferences(preferences, (state) => state.mode);
  const devices = usePreferences(preferences, (state) => state.preferences.canvas.devices);
  const viewOptions = usePreferences(preferences, viewOptionsOf, shallow);
  // The grips name a side's px in Advanced mode, "Custom" in Simple (C4a, #1830).
  const advanced = useEditorLevel() === "advanced";
  /** The edit-only previews the user turned on (UX-26), for this window. */
  const [editPreviews] = useState(() => createPreviewStore());
  // The canvas engine as the areas see it, while one is mounted (2.20, B1).
  const [host] = useState(createEngineHost);
  const panels = usePanelRegistry();
  const toolbars = useContextualToolbars();
  // *Edit* on an image (F-ED-25) opens the Edit panel's image picker: the panel shows, and the
  // field opens it once it is drawn.
  const [imagePicks] = useState(createImagePickRequests);
  const pickImageRef = useRef((nodeId: string) => {
    panels.show("edit");
    imagePicks.request(nodeId);
  });
  const { history } = session;
  const registry = useCommandRegistry();
  // What the areas draw over the canvas (#2006): the element menu, the link popover, their dialogs.
  const [overlays] = useState(createEditorOverlays);
  // What an area's commands open of the editor's own: the Edit panel's image picker.
  const [dialogs] = useState<EditorDialogs>(() => ({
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
    engine.setStriped(isStriped(site.theme));
    engine.mount(element, {
      library: session.library,
      theme: site.theme,
      // An error in the canvas stays there, and becomes a local crash report (R3).
      errorBoundary: canvasErrorBoundary(createErrorRetry(session, "canvas")),
      onError: (error, caught) => reportError(caught ? "render-error" : "uncaught-error", error),
    });
    if (mountMode !== "design") {
      engine.setMode(mountMode);
    }
    const page = currentPage(session);
    if (page !== undefined) {
      engine.loadPage(page.doc, canvasLayout(site, page.id), site.sharedSections);
    }
    const connection = connectEngine(confirmSharedRemovals(engine, session, siteWide), session);
    setEngine(engine);
    // Undo or Redo held for a change's version (#1344), dropped as the editor closes.
    const held = new Set<() => void>();
    // One handler for the whole window (U4); the engine reports keys pressed inside its iframe.
    const removeKeys = installHistoryKeys(
      window,
      (command) => {
        // Asked as it's pressed, not once a held one runs: a dialog opened since isn't its concern.
        if (command !== "cancel" && !undoReachesSite(document)) return false;
        const run = (pressed: HistoryCommand) => {
          connection.flush();
          return runHistoryCommand(session, pressed);
        };
        // Nothing changes while a question about the whole site waits for its answer (D7), and
        // Esc goes to the dialog; Undo pressed as the answered change waits for its version (4.6)
        // comes once it's made (#1344).
        return historyCommandMindingQuestions(siteWide, command, run, held);
      },
      // Ctrl/Cmd+Z in a dialog's text undoes the text, not a step of the site behind it (#421
      // review); elsewhere in a dialog it is the site's, or nothing's (`undoReachesSite`).
      { ignore: (event) => isDialogText(event.target) },
    );
    // The areas' connections to the canvas, and their commands on it (2.20, B1).
    const detach = host.attach({ engine, connection });
    const frameStops: (() => void)[] = [];
    const stopFrameKeys = () => {
      for (const stop of frameStops.splice(0)) stop();
    };
    const stopFrameWindow = engine.onFrameWindow((frameWindow) => {
      stopFrameKeys();
      if (frameWindow === null) return;
      // The keys that move the focus out of the canvas, before the shortcuts: F6 is one (#2836).
      frameStops.push(watchMovingKeys(frameWindow), installCommandShortcuts(frameWindow, registry));
    });

    return () => {
      setEngine(null);
      stopFrameWindow();
      stopFrameKeys();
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

  // The theme's dark colours, where the Header shows the logo for dark backgrounds (HH-2), and
  // whether it stripes the page, which a short page's end reads (#2809): worked
  // out again only when the theme changes, and drawn again only when they do.
  useEffect(() => {
    if (engine === null) return;
    let theme: ThemeTokens | undefined;
    const show = () => {
      const next = history.document.getState().theme;
      if (next === theme) return;
      theme = next;
      engine.setDarkGrounds(darkGroundsOf(next));
      engine.setStriped(isStriped(next));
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

  // "Deleted Heading · Undo" after each delete (D4, 1.11), and the links a step leaves behind (#2873).
  useEffect(
    () =>
      installStepNotices(
        session,
        drawings,
        {
          show: (message, options) => toast(message, options),
          dismiss: (id) => toast.dismiss(id),
          whenOff: whenOffToasts,
        },
        () => host.flush(),
      ),
    [session, drawings, host],
  );

  // The areas' panels, commands, toolbars and connections to the canvas (2.20, B1), in the order
  // of the composition root's list. Each follows the mode itself, through the preferences. A
  // dependency that changes connects them again, which closes any open overlay: each area makes
  // its overlay's component as it registers.
  useEffect(
    () =>
      connectAreas(
        areas,
        {
          api,
          session,
          commands: registry,
          panels,
          toolbars,
          preferences,
          engine: host,
          compileCss,
          editPreviews,
          dialogs,
          overlays,
          imagePicks,
        },
        services,
      ),
    [
      api,
      areas,
      session,
      registry,
      panels,
      toolbars,
      preferences,
      host,
      compileCss,
      editPreviews,
      dialogs,
      overlays,
      imagePicks,
      services,
    ],
  );

  return (
    <div className="editor">
      <CanvasBreadcrumbs session={session} engine={engine} end={breadcrumbsEnd} />
      <SharedRegionBanner session={session} />
      <EditorOverlays registry={overlays} engine={engine} session={session} />
      {/* A spacing grip's sizes, from a click or Enter on it (#1830). */}
      <GripPicker engine={engine} session={session} flush={() => host.flush()} />
      <div className="editor__stage">
        <section
          className="editor__canvas"
          aria-label={t("editor.canvas")}
          {...{ [REGION_ATTRIBUTE]: "" }}
          ref={canvasRef}
        />
        <CanvasCover engine={engine} status={stylesStatus} />
        <CanvasEdges session={session} view={canvasView} container={canvasRef} devices={devices} />
      </div>
    </div>
  );
}
