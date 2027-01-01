import { toast } from "@webforge/editor-ui";
import type { ReadonlyStore } from "@webforge/history";
import { plural, reason, t } from "@webforge/i18n";
import { FileCode2Icon } from "lucide-react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { CanvasApi } from "../../shared/ipc/canvas.js";
import { callMain } from "../call-main.js";
import type { EditorSession } from "../editor/editor-session.js";
import { type ClassCatalogue, useClassCatalogue } from "../fields/index.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { availability, type CommandRegistry } from "../shell/commands.js";
import type { PanelRegistry } from "../shell/panels.js";
import type { PreferencesStore } from "../shell/preferences-store.js";
import { StylesheetPanel } from "./StylesheetPanel.js";
import {
  editStylesheet,
  moveLookToCss,
  type StylesheetSession,
  stylesheetOf,
  targetSelected,
} from "./stylesheet-actions.js";
import { type StylesheetFacts, stylesheetFacts } from "./stylesheet-data.js";

/** The Stylesheet panel's id. */
export const STYLESHEET_PANEL_ID = "stylesheet";

/** What the panel works on. */
export type StylesheetPanelOptions = {
  readonly session: StylesheetSession & Pick<EditorSession, "history" | "catalogue">;
  readonly panels: PanelRegistry;
  readonly commands: Pick<CommandRegistry, "register" | "update" | "run">;
  readonly preferences: Pick<PreferencesStore, "getState" | "subscribe">;
  /** The canvas styles worker: the class catalogue, an item's markup and its classes' CSS. */
  readonly canvas: () => CanvasApi;
  /** Whether the owner has confirmed the addresses Settings allow (#649). */
  readonly allowListConfirmed: ReadonlyStore<boolean>;
};

/**
 * Puts the Stylesheet panel (CT-8, 6.8) in the bottom drawer, in Advanced mode only, with *Site ›
 * Stylesheet* to show it and *Target this element* and *Move this look to CSS* in the command box.
 * Returns a function that removes them.
 */
export function registerStylesheetPanel(options: StylesheetPanelOptions): () => void {
  const { session, panels, commands, preferences } = options;
  /**
   * Where the caret goes next, once: a new object each time, so the same position moves it again,
   * and cleared once the panel has put it there, so reopening the panel leaves the caret alone.
   */
  const caret = createStore<{ readonly at: number } | undefined>(() => undefined);

  const show = () => {
    panels.show(STYLESHEET_PANEL_ID);
  };
  /** Whether a class is being made or a look moved: pressed again meanwhile, each would do it twice. */
  const writing = createStore<boolean>(() => false);
  const state = () => availability(writing.getState() ? reason("stylesheet.writing") : undefined);
  const setWriting = (now: boolean) => {
    writing.setState(now, true);
    for (const id of [COMMAND_IDS.stylesheetTarget, COMMAND_IDS.stylesheetMoveLook]) {
      commands.update(id, state());
    }
  };
  const write = (work: () => Promise<unknown>) => {
    if (writing.getState()) return;
    setWriting(true);
    void work().finally(() => setWriting(false));
  };
  const target = () => {
    write(() =>
      callMain(
        async () => {
          const done = await targetSelected(session, options.canvas());
          if ("refused" in done) {
            toast(done.refused);
            return;
          }
          show();
          caret.setState({ at: done.caret }, true);
        },
        { context: "stylesheet.target", failed: t("stylesheet.target.failed") },
      ),
    );
  };
  const moveLook = () => {
    write(() =>
      callMain(
        async () => {
          const done = await moveLookToCss(session, options.canvas());
          if ("refused" in done) {
            toast(done.refused);
            return;
          }
          show();
          caret.setState({ at: done.caret }, true);
          const kept = [
            ...(done.kept > 0 ? [plural("stylesheet.move.kept", done.kept)] : []),
            ...(done.keptColours ? [t("stylesheet.move.keptColours")] : []),
          ];
          if (kept.length > 0) toast(kept.join(" "));
        },
        { context: "stylesheet.moveLook", failed: t("stylesheet.move.failed") },
      ),
    );
  };

  /**
   * What completion and lint read of the site, worked out again only when what it's made of
   * changes: the pages, the Header and Footer, the shared sections, the theme or the catalogue.
   * Typing in the stylesheet changes none of them, so a pause in it renders nothing again.
   */
  let siteFacts: (StylesheetFacts & { readonly made: readonly unknown[] }) | null = null;
  const factsFor = (catalogue: ClassCatalogue | undefined) => {
    const site = session.history.document.getState();
    const made = [site.pages, site.layout, site.sharedSections, site.theme, catalogue];
    if (siteFacts?.made.every((part, index) => part === made[index]) === true) return siteFacts;
    siteFacts = { made, ...stylesheetFacts(site, session, catalogue) };
    return siteFacts;
  };

  function Stylesheet() {
    const theme = useStore(session.history.document, (site) => site.theme);
    const hasSelection = useStore(session.ui, (ui) => ui.nodeId !== null);
    const at = useStore(caret);
    const isWriting = useStore(writing);
    // One that can't be listed only leaves its classes out of what completion offers.
    const { catalogue } = useClassCatalogue(options.canvas, theme);
    return (
      <StylesheetPanel
        css={stylesheetOf(session.history.document.getState())}
        followCss={(show) => {
          // As it is now first: it may have changed while the editor loaded.
          show(stylesheetOf(session.history.document.getState()));
          return session.history.document.subscribe((site) => show(stylesheetOf(site)));
        }}
        onChange={(next) => editStylesheet(session, next)}
        siteData={() => factsFor(catalogue).data}
        lintData={() => {
          const facts = factsFor(catalogue);
          return {
            site: session.history.document.getState(),
            variables: facts.data.variables,
            used: facts.used,
            allowListConfirmed: options.allowListConfirmed.getState(),
            components: session.catalogue(),
          };
        }}
        hasSelection={hasSelection}
        writing={isWriting}
        onTarget={target}
        onMoveLook={moveLook}
        caret={at}
        onCaretShown={() => caret.setState(undefined, true)}
      />
    );
  }

  const removePanel = panels.register({
    id: STYLESHEET_PANEL_ID,
    slot: "drawer",
    title: t("stylesheet.panelTitle"),
    icon: FileCode2Icon,
    advancedOnly: true,
    component: Stylesheet,
  });
  // The commands are there in Advanced mode only, as the panel is: Simple mode's menus and command
  // box don't list them (#1016).
  const advanced = () => preferences.getState().preferences.editorLevel === "advanced";
  const register = () => [
    commands.register({
      id: COMMAND_IDS.stylesheet,
      label: t("stylesheet.command"),
      menu: "site",
      keywords: ["CSS", "custom.css"],
      run: show,
    }),
    commands.register({
      id: COMMAND_IDS.stylesheetTarget,
      label: t("stylesheet.target"),
      keywords: ["CSS"],
      ...state(),
      run: target,
    }),
    commands.register({
      id: COMMAND_IDS.stylesheetMoveLook,
      label: t("stylesheet.move"),
      keywords: ["CSS"],
      ...state(),
      run: moveLook,
    }),
  ];
  let removeCommands = advanced() ? register() : [];
  const stopFollowing = preferences.subscribe(() => {
    const registered = removeCommands.length > 0;
    if (advanced() === registered) return;
    for (const remove of removeCommands) remove();
    removeCommands = advanced() ? register() : [];
  });
  return () => {
    stopFollowing();
    for (const remove of removeCommands) remove();
    removePanel();
  };
}
