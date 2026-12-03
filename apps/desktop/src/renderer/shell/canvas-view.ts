import type { CanvasEngine, CanvasSize } from "@webforge/engine";
import { createStore, type StoreApi } from "zustand/vanilla";

/** How big the canvas shows the page: a fixed scale (1 = 100%), or as large as fits. */
export type CanvasZoom = number | "fit";

/**
 * The canvas's zoom and size (F-ED-8). Like the device view, they are view state: never an undo
 * step (U6), and not saved with the site.
 */
type CanvasViewState = {
  readonly zoom: CanvasZoom;
  /** Unknown until the canvas has shown the page. */
  readonly size: CanvasSize | null;
};

/** A store of {@link CanvasViewState}; one per window. */
export type CanvasView = StoreApi<CanvasViewState>;

/** A new canvas view: fitted, size unknown. */
export function createCanvasView(): CanvasView {
  return createStore<CanvasViewState>()(() => ({ zoom: "fit", size: null }));
}

/** The zoom levels the toolbar offers, besides Fit. */
export const ZOOM_LEVELS = [0.25, 0.5, 0.75, 1, 1.5, 2] as const;
const MIN_ZOOM = ZOOM_LEVELS[0];
const MAX_ZOOM = ZOOM_LEVELS[ZOOM_LEVELS.length - 1] as number;

/**
 * The zoom level after `scale` (the scale the canvas shows, Fit's included) going in or out one
 * step (F-ED-27: Mod + = and Mod + −), staying at the last level at either end.
 */
export function zoomStep(scale: number, direction: "in" | "out"): number {
  if (direction === "in") {
    return ZOOM_LEVELS.find((level) => level > scale + 0.005) ?? MAX_ZOOM;
  }
  return ZOOM_LEVELS.findLast((level) => level < scale - 0.005) ?? MIN_ZOOM;
}

/** What a canvas engine offers for zoom (#130). */
type ZoomableCanvas = Pick<CanvasEngine, "setZoom" | "onCanvasSize">;

/** Scales this close are the same zoom (reports round, and floats aren't exact). */
const sameZoom = (a: number, b: number) => Math.abs(a - b) < 0.005;

/**
 * How long a chosen zoom may take to show. Reports until then are from before it took effect (or
 * the engine wasn't ready and dropped it), so the zoom is asked for again; after that, a report
 * without it means the canvas fits the page instead.
 */
const ZOOM_SETTLE_MS = 1_000;

/** How {@link connectCanvasView} learns of time and of the device view. */
type CanvasViewOptions = {
  /** The clock {@link ZOOM_SETTLE_MS} is measured on. */
  readonly now?: () => number;
  /**
   * Calls `listener` whenever the canvas is to show a new device view or width, and returns a
   * function that stops it.
   */
  readonly onViewport?: (listener: () => void) => () => void;
};

/**
 * Keeps a canvas engine and the canvas view in step: the chosen zoom goes to the engine, and the
 * size and scale it shows come back for the readout. The engine's reports are the truth: a chosen
 * zoom stays as the canvas changes size (#1817), but a device view fits the page again, so it shows
 * Fit at once, and a chosen zoom that the canvas no longer shows becomes Fit (see
 * {@link ZOOM_SETTLE_MS} for one not shown yet). At Fit, the page follows the canvas's size.
 * Returns a function that disconnects them.
 */
export function connectCanvasView(
  engine: ZoomableCanvas,
  view: CanvasView,
  { now = () => performance.now(), onViewport }: CanvasViewOptions = {},
): () => void {
  /** A zoom asked of the engine that no report has shown yet, and when it was asked. */
  let requested: { readonly zoom: number; readonly at: number } | null = null;
  /**
   * The scale the canvas last reported, while it still holds: a new device view makes it unknown
   * until the next report.
   */
  let shown: number | null = null;
  const send = (zoom: CanvasZoom) => {
    // A zoom the canvas already shows brings no report, as the engine reports only a change, so it
    // isn't waited for (#1905). Puck is still told it was chosen.
    const settled = zoom === "fit" || (shown !== null && sameZoom(shown, zoom));
    requested = settled ? null : { zoom, at: now() };
    engine.setZoom(zoom);
  };
  send(view.getState().zoom);
  const stopZoom = view.subscribe((state, previous) => {
    // Also after a re-fit set Fit below: asking a fitted canvas to fit again changes nothing.
    if (state.zoom !== previous.zoom) {
      send(state.zoom);
    }
  });
  const stopViewport = onViewport?.(() => {
    // The engine fits the page to a new device view (#1817): a zoom chosen before it, shown or
    // waiting, gives way to Fit now, not at the next report (#1905).
    requested = null;
    shown = null;
    if (view.getState().zoom !== "fit") view.setState({ zoom: "fit" });
  });
  const stopSize = engine.onCanvasSize((size) => {
    shown = size.zoom;
    const { zoom } = view.getState();
    if (requested !== null) {
      if (sameZoom(size.zoom, requested.zoom)) {
        requested = null;
        view.setState({ size });
        return;
      }
      if (now() - requested.at < ZOOM_SETTLE_MS) {
        engine.setZoom(requested.zoom);
        view.setState({ size });
        return;
      }
      // Still not shown after a while: the canvas fits the page instead.
      requested = null;
    }
    const refitted = zoom !== "fit" && !sameZoom(size.zoom, zoom);
    view.setState(refitted ? { size, zoom: "fit" } : { size });
  });
  return () => {
    stopZoom();
    stopViewport?.();
    stopSize();
  };
}
