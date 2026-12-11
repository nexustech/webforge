import { reason, t } from "@webforge/i18n";
import { createStore } from "zustand/vanilla";
import { disposers } from "../editor/disposers.js";
import { COMMAND_IDS } from "./command-ids.js";
import { availability, type CommandRegistry } from "./commands.js";

/** A side column, or the bottom panel. */
export type PanelSide = "left" | "right" | "drawer";

/** What the window's panels show: each column and the bottom panel, and which columns have any. */
export type PanelsShown = {
  readonly shown: { readonly left: boolean; readonly right: boolean; readonly drawer: boolean };
  readonly filled: { readonly left: boolean; readonly right: boolean };
};

/** What the layout does when asked, while it's drawn. */
export type PanelActions = {
  /** Shows a hidden column or the bottom panel, hides a shown one. */
  toggle(side: PanelSide): void;
  /** Both columns at their first width, the bottom panel hidden. */
  reset(): void;
};

/**
 * Between the panel commands and the layout that draws the panels (#2007): the layout attaches
 * what it does and says what it shows; the commands ask it and tick what's shown.
 */
export type PanelControls = {
  /** The layout's actions, while it's drawn; returns what takes them away. */
  attach(actions: PanelActions): () => void;
  /** The layout says what it shows. */
  show(state: PanelsShown): void;
  toggle(side: PanelSide): void;
  reset(): void;
  current(): PanelsShown;
  subscribe(listener: () => void): () => void;
};

/** The window's panel controls, before the layout is drawn: both columns shown, the drawer not. */
export function createPanelControls(): PanelControls {
  const state = createStore<PanelsShown>(() => ({
    shown: { left: true, right: true, drawer: false },
    filled: { left: true, right: true },
  }));
  let attached: PanelActions | undefined;
  return {
    attach(actions) {
      attached = actions;
      return () => {
        if (attached === actions) attached = undefined;
      };
    },
    show: (next) => state.setState(next, true),
    toggle: (side) => attached?.toggle(side),
    reset: () => attached?.reset(),
    current: () => state.getState(),
    subscribe: (listener) => state.subscribe(listener),
  };
}

/** Each toggle's command, and the side it shows or hides. */
const TOGGLES = [
  [COMMAND_IDS.toggleLeftPanels, "left", "command.toggleLeftPanels"],
  [COMMAND_IDS.toggleRightPanels, "right", "command.toggleRightPanels"],
  [COMMAND_IDS.toggleDrawer, "drawer", "command.toggleDrawer"],
] as const;

/** A toggle's tick and availability: a column with no panels has nothing to show (#2187). */
function toggleState(side: PanelSide, { shown, filled }: PanelsShown) {
  const empty = side !== "drawer" && !filled[side];
  return {
    checked: shown[side],
    ...availability(empty ? reason("shell.disabled.noPanels") : undefined),
  };
}

/**
 * View › Left Panels, Bottom Panel and Right Panels, ticked while shown (#1195), and Reset Panels
 * (#2007: ShellLayout registered them as it drew). Returns what removes them.
 */
export function registerPanelCommands(
  commands: Pick<CommandRegistry, "register" | "update">,
  controls: PanelControls,
): () => void {
  let last = controls.current();
  const follow = () => {
    const next = controls.current();
    for (const [id, side] of TOGGLES) {
      const before = toggleState(side, last);
      const after = toggleState(side, next);
      if (before.checked !== after.checked || before.enabled !== after.enabled) {
        commands.update(id, after);
      }
    }
    last = next;
  };
  return disposers(
    ...TOGGLES.map(([id, side, label]) =>
      commands.register({
        id,
        label: t(label),
        menu: "view",
        ...toggleState(side, last),
        run: () => controls.toggle(side),
      }),
    ),
    commands.register({
      id: COMMAND_IDS.resetPanels,
      label: t("command.resetPanels"),
      menu: "view",
      run: () => controls.reset(),
    }),
    controls.subscribe(follow),
  ).dispose;
}
