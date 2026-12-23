import type { Viewport } from "@webforge/engine";
import { type DisabledReasonText, type MessageKey, reason, t } from "@webforge/i18n";
import { INTERFACE_ZOOM_LEVELS, interfaceZoomStep } from "../../shared/ipc/prefs.js";
import { disposers } from "../editor/disposers.js";
import { type CanvasView, zoomStep } from "./canvas-view.js";
import { COMMAND_IDS } from "./command-ids.js";
import { availability, type CommandRegistry } from "./commands.js";
import type { PreferencesStore } from "./preferences-store.js";

/**
 * The View menu's zoom and device views (F-ED-27: Mod + =/−/0/9 and Mod + 1/2/3), as the canvas
 * toolbar sets them: view state, never an undo step (U6). Zooming in or out goes one of the
 * toolbar's levels from the scale the canvas shows, Fit's included. Returns a function that removes
 * them.
 */
export function registerViewCommands(
  registry: CommandRegistry,
  session: { setViewport(viewport: Viewport): void },
  view: CanvasView,
): () => void {
  const shownScale = () => {
    const { zoom, size } = view.getState();
    return typeof zoom === "number" ? zoom : (size?.zoom ?? 1);
  };
  const zoomTo = (zoom: number | "fit") => () => view.setState({ zoom });
  const show = (viewport: Viewport) => () => session.setViewport(viewport);
  const removers = disposers(
    registry.register({
      id: COMMAND_IDS.zoomIn,
      label: t("command.zoomIn"),
      menu: "view",
      run: () => view.setState({ zoom: zoomStep(shownScale(), "in") }),
    }),
    registry.register({
      id: COMMAND_IDS.zoomOut,
      label: t("command.zoomOut"),
      menu: "view",
      run: () => view.setState({ zoom: zoomStep(shownScale(), "out") }),
    }),
    registry.register({
      id: COMMAND_IDS.zoomActual,
      label: t("command.zoomActual"),
      menu: "view",
      run: zoomTo(1),
    }),
    registry.register({
      id: COMMAND_IDS.zoomFit,
      label: t("command.zoomFit"),
      menu: "view",
      run: zoomTo("fit"),
    }),
    registry.register({
      id: COMMAND_IDS.desktopView,
      label: t("command.desktopView"),
      menu: "view",
      run: show("desktop"),
    }),
    registry.register({
      id: COMMAND_IDS.tabletView,
      label: t("command.tabletView"),
      menu: "view",
      run: show("tablet"),
    }),
    registry.register({
      id: COMMAND_IDS.mobileView,
      label: t("command.mobileView"),
      menu: "view",
      run: show("mobile"),
    }),
  );
  return () => {
    removers.dispose();
  };
}

/** The canvas's View options with a key (#857), each named for what choosing it does. */
const VIEW_OPTION_COMMANDS = [
  {
    id: COMMAND_IDS.showOutlines,
    option: "showOutlines",
    show: "command.showOutlines",
    hide: "command.hideOutlines",
  },
  {
    id: COMMAND_IDS.elementNames,
    option: "elementNames",
    show: "command.showElementNames",
    hide: "command.hideElementNames",
  },
] as const satisfies readonly {
  readonly id: string;
  readonly option: "showOutlines" | "elementNames";
  readonly show: MessageKey;
  readonly hide: MessageKey;
}[];

/**
 * View → Show/Hide Outlines and Show/Hide Element Names (#857, product/06 §5): the canvas
 * toolbar's View options, turned on and off from the keyboard. A preference, never an undo step
 * (U6). Each is named for what it does now, so it's registered again when its option changes.
 * Returns a function that removes them.
 */
export function registerViewOptionCommands(
  registry: CommandRegistry,
  preferences: Pick<PreferencesStore, "getState" | "subscribe" | "change">,
): () => void {
  const removers = new Map<string, () => void>();
  const shown = new Map<string, boolean>();
  const register = () => {
    const { canvas } = preferences.getState().preferences;
    for (const { id, option, show, hide } of VIEW_OPTION_COMMANDS) {
      const on = canvas[option];
      if (shown.get(id) === on) continue;
      removers.get(id)?.();
      shown.set(id, on);
      removers.set(
        id,
        registry.register({
          id,
          label: t(on ? hide : show),
          menu: "view",
          run: () => {
            const current = preferences.getState().preferences.canvas;
            preferences.change({ canvas: { ...current, [option]: !current[option] } });
          },
        }),
      );
    }
  };
  register();
  const unsubscribe = preferences.subscribe(register);
  return () => {
    unsubscribe();
    for (const remove of removers.values()) remove();
  };
}

/**
 * View → Zoom In Interface, Zoom Out Interface and Reset Interface Zoom (Mod + Alt + =, − and 0):
 * the whole window's scale, as VS Code zooms, unlike the canvas's Zoom In and Zoom Out. A
 * preference, so it's kept after a restart, never an undo step (U6); main zooms the windows when it
 * changes. Zoom In and Zoom Out are off at the largest and smallest level, saying why; Reset is
 * left out of the menus at 100%, where it has nothing to put back, its keys doing nothing then
 * (#2187; product owner, 9 Dec 2026, "Hide Reset at 100%"). Returns a function that removes them.
 */
export function registerInterfaceZoomCommands(
  registry: CommandRegistry,
  preferences: Pick<PreferencesStore, "getState" | "subscribe" | "change">,
): () => void {
  const zoom = () => preferences.getState().preferences.interfaceZoom;
  const zoomTo = (interfaceZoom: number) => {
    if (interfaceZoom !== zoom()) preferences.change({ interfaceZoom });
  };
  const commands = [
    {
      id: COMMAND_IDS.interfaceZoomIn,
      label: "command.interfaceZoomIn",
      off: (now: number) =>
        now < Math.max(...INTERFACE_ZOOM_LEVELS)
          ? undefined
          : reason("command.interfaceZoomIn.most"),
      hidden: () => false,
      run: () => zoomTo(interfaceZoomStep(zoom(), "in")),
    },
    {
      id: COMMAND_IDS.interfaceZoomOut,
      label: "command.interfaceZoomOut",
      off: (now: number) =>
        now > Math.min(...INTERFACE_ZOOM_LEVELS)
          ? undefined
          : reason("command.interfaceZoomOut.most"),
      hidden: () => false,
      run: () => zoomTo(interfaceZoomStep(zoom(), "out")),
    },
    {
      id: COMMAND_IDS.interfaceZoomReset,
      label: "command.interfaceZoomReset",
      // Never off: left out of the menus instead at 100%, with no zoom to put back.
      off: () => undefined,
      hidden: (now: number) => now === 1,
      run: () => zoomTo(1),
    },
  ] as const satisfies readonly {
    readonly id: string;
    readonly label: MessageKey;
    /** Why it's off at the zoom given, if it is (#2187). */
    readonly off: (zoom: number) => DisabledReasonText | undefined;
    /** Whether the menus and the command box leave it out at the zoom given (#2187). */
    readonly hidden: (zoom: number) => boolean;
    readonly run: () => void;
  }[];
  const removers = disposers(
    ...commands.map(({ id, label, off, hidden, run }) =>
      registry.register({
        id,
        label: t(label),
        menu: "view",
        ...availability(off(zoom())),
        hidden: hidden(zoom()),
        run,
      }),
    ),
  );
  removers.add(
    preferences.subscribe(() => {
      for (const { id, off, hidden } of commands) {
        registry.update(id, { ...availability(off(zoom())), hidden: hidden(zoom()) });
      }
    }),
  );
  return removers.dispose;
}
