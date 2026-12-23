import type { CanvasEngine } from "@webforge/engine";
import { reason, refusal, t } from "@webforge/i18n";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { availability, type CommandRegistry, untilFirstUpdate } from "../shell/commands.js";
import { similarTo, toggleSelectedHidden } from "./bulk-layers.js";
import type { EditorSession } from "./editor-session.js";
import {
  hideRefusal,
  type Layer,
  type LayersSession,
  renameRefusal,
  selectSimilarRefusal,
  shownLayer,
  toggleLayerHidden,
} from "./layers.js";
import { splitText } from "./split-text.js";

/** What registering the element commands takes besides the registry and the session. */
type ElementCommandsDeps = {
  /** The canvas engine: the chip's Edit, Style and Hide, Alt + Enter's splits, and editing text. */
  readonly engine: CanvasEngine;
  /** Records the canvas's pending edits first. */
  readonly beforeAction: () => void;
  /** Opens the image picker for *Edit* on an image. */
  readonly pickImage: (nodeId: string) => void;
  /** Asks for a layer's name (*Rename…*, F2). */
  readonly rename: (layer: Layer) => void;
  /** Says why Mod + / can't hide or show the elements selected (1.31), or a split didn't happen. */
  readonly notify: (message: string) => void;
};

/**
 * *Leave Off the Website*, or *Put Back on the Website* for an element that's off it (F-ED-27:
 * Mod + /, named by what it will do, #1016), in the Edit menu and the command box, and what the canvas's quick actions ask of the app (F-ED-25): hiding or showing an element,
 * the image picker for *Edit* on an image (`pickImage`), and *Style this ‹kind›…* (3.13a), the
 * command of that name, for the element the bar is on, which is the one selected. Hiding is Layers' own step ("Hid
 * Heading"), so it reads the same wherever it is done, and only a layer can be hidden: not an
 * element of the shared Header or Footer, nor one inside a linked copy. Content mode's lock (M3)
 * turns it off. *Rename…* (F2, 1.30) asks for a layer's name (`rename`), in Content mode too: names
 * aren't layout. While several elements are selected, Mod + / hides or shows them all as one step,
 * or `notify` says why it can't (1.31). *Select similar* (1.35) selects every element of the
 * page like the selected one, which the bulk actions then act on; it changes no layout, so Content
 * mode keeps it. Returns a function that removes them, and one that follows the lock.
 */
export function registerElementCommands(
  registry: CommandRegistry,
  session: LayersSession & Pick<EditorSession, "selectElements">,
  { engine, beforeAction, pickImage, rename, notify }: ElementCommandsDeps,
): {
  readonly remove: () => void;
  readonly setLayoutLocked: (locked: boolean) => void;
} {
  let locked = false;
  /** Whether element `id` can be hidden or shown now. */
  const several = () => (session.ui.getState().others ?? []).length > 0;
  /** Whether element `id` alone can be hidden or shown: a layer, while the layout isn't locked. */
  const canHideOne = (id: string) => !locked && shownLayer(session, id) !== undefined;
  // Several are tried together, and the reason given if they can't be (1.31).
  const canHide = (id: string | null) => id !== null && (several() ? !locked : canHideOne(id));
  const hide = (id: string) => {
    if (!canHideOne(id)) return;
    beforeAction();
    toggleLayerHidden(session, id);
  };
  /**
   * Whether Mod + / puts the selection back on the website: every selected element is off it.
   * Otherwise it leaves them off, as one element's switch and Layers' toolbar do.
   */
  const putsBack = () => {
    const { nodeId, others = [] } = session.ui.getState();
    if (nodeId === null) return false;
    return [nodeId, ...others].every((id) => shownLayer(session, id)?.hidden === true);
  };
  /** The command's name, by what it will do (#1016). */
  const toggleLabel = () => t(putsBack() ? "canvas.putBack" : "canvas.leaveOff");
  const removeCommand = registry.register({
    id: COMMAND_IDS.toggleHidden,
    label: toggleLabel(),
    menu: "edit",
    // Found by what it does, whichever name it has now.
    keywords: [t("canvas.leaveOff"), t("canvas.putBack"), t("canvas.hide"), t("canvas.show")],
    ...untilFirstUpdate(),
    run: () => {
      const { nodeId } = session.ui.getState();
      if (nodeId === null || locked) return;
      if (several()) {
        beforeAction();
        const { refused } = toggleSelectedHidden(session);
        if (refused !== undefined) notify(refused);
      } else {
        hide(nodeId);
      }
    },
  });
  // One element's name: off while several are selected (1.31).
  const selectedLayer = () => {
    const { nodeId, others = [] } = session.ui.getState();
    return nodeId === null || others.length > 0 ? undefined : shownLayer(session, nodeId);
  };
  const removeRename = registry.register({
    id: COMMAND_IDS.rename,
    label: t("canvas.rename"),
    menu: "edit",
    ...untilFirstUpdate(),
    run: () => {
      const layer = selectedLayer();
      if (layer !== undefined) rename(layer);
    },
  });
  const similar = () => {
    const { nodeId } = session.ui.getState();
    return nodeId === null ? undefined : similarTo(session, nodeId);
  };
  const removeSimilar = registry.register({
    id: COMMAND_IDS.selectSimilar,
    label: t("canvas.selectSimilar"),
    menu: "edit",
    ...untilFirstUpdate(),
    run: () => {
      const ids = similar();
      if (ids !== undefined) session.selectElements(ids);
    },
  });
  const stopRequests = engine.onElementRequest((request) => {
    if (request.kind === "pickImage") pickImage(request.nodeId);
    else if (request.kind === "style") void registry.run(COMMAND_IDS.styleThis);
    else hide(request.nodeId);
  });
  // Alt + Enter in rich text (F-ED-27): adding an element changes the layout, which Content mode
  // locks (M3).
  const stopSplits = engine.onTextSplit((split) => {
    if (locked) {
      notify(refusal("canvas.splitText.locked"));
      return;
    }
    beforeAction();
    if (splitText(session, split, notify) !== undefined) {
      // The text after the caret is edited on, as the editor was.
      requestAnimationFrame(() => engine.perform("editText"));
    }
  });
  const update = () => {
    // Each off says why (#1010, #2187); the refusals cover nothing selected, so an element they
    // let through and it can't find isn't on the page.
    const none = () => reason("shell.disabled.notOnPage");
    const hidable = canHide(session.ui.getState().nodeId);
    registry.update(COMMAND_IDS.toggleHidden, {
      ...availability(hidable ? undefined : (hideRefusal(session, locked) ?? none())),
      label: toggleLabel(),
    });
    // The layer is found once; why there's none only when there isn't (#1677).
    const layer = selectedLayer();
    registry.update(
      COMMAND_IDS.rename,
      availability(layer === undefined ? (renameRefusal(session) ?? none()) : undefined),
    );
    registry.update(
      COMMAND_IDS.selectSimilar,
      availability(similar() === undefined ? (selectSimilarRefusal(session) ?? none()) : undefined),
    );
  };
  update();
  // The selection, or the page under it, changes what can be hidden.
  const stopSelection = session.ui.subscribe(update);
  const stopDocument = session.history.document.subscribe(update);
  return {
    remove: () => {
      stopDocument();
      stopSelection();
      stopRequests();
      stopSplits();
      removeRename();
      removeSimilar();
      removeCommand();
    },
    setLayoutLocked: (next) => {
      locked = next;
      update();
    },
  };
}
