import type { MenuPoint } from "@webforge/editor-ui";
import type { CanvasEngine } from "@webforge/engine";
import { type DisabledReasonText, t } from "@webforge/i18n";
import { LAYER_NAME_MAX } from "@webforge/model";
import { type ComponentType, useEffect, useRef, useState } from "react";
import type { EditorOverlayProps } from "../editor/editor-overlays.js";
import type { EditorSession } from "../editor/editor-session.js";
import { type Layer, layerItem, renameLayer, renameRefusal, shownLayer } from "../editor/layers.js";
import type { DialogRequest } from "../shell/dialog-request.js";
import { NameDialog } from "../shell/NameDialog.js";
import { ElementMenu } from "./ElementMenu.js";

/** The selected element's layer on the shown page, if it is one (not the Header or Footer). */
function selectedLayer(session: EditorSession): Layer | undefined {
  const { nodeId } = session.ui.getState();
  return nodeId === null ? undefined : shownLayer(session, nodeId);
}

/** Props of {@link CanvasElementMenu}. */
export type CanvasElementMenuProps = {
  readonly engine: CanvasEngine | null;
  readonly session: EditorSession;
  /** The layer whose name the dialog asks for, if it is open: from Rename here, or F2 (1.30). */
  readonly renaming: Layer | null;
  readonly onRenamingChange: (layer: Layer | null) => void;
};

/**
 * The element menu on the canvas (1.35): a right-click on an element selects it and opens the
 * menu Layers has too. Rename asks for the name in a dialog, as Layers isn't always showing; F2
 * opens the same dialog (see `element-commands.ts`).
 */
export function CanvasElementMenu({
  engine,
  session,
  renaming,
  onRenamingChange: setRenaming,
}: CanvasElementMenuProps) {
  const [at, setAt] = useState<MenuPoint | null>(null);
  // The element's layer and why Rename is off, as they were when the menu opened: kept while it
  // fades out, so the closing menu draws what it showed (#2251's review).
  const [opened, setOpened] = useState<{
    readonly layer: Layer | undefined;
    readonly renameReason: DisabledReasonText | undefined;
  }>({ layer: undefined, renameReason: undefined });
  // What had the focus when the menu opened (the canvas), to give it back when it closes; or, if
  // Rename was chosen, the layer whose name to ask for once it has closed.
  const opener = useRef<Element | null>(null);

  useEffect(
    () =>
      engine?.onContextMenu(({ nodeId, x, y }) => {
        opener.current = document.activeElement;
        session.select(nodeId);
        setOpened({ layer: selectedLayer(session), renameReason: renameRefusal(session) });
        setAt({ x, y });
      }),
    [engine, session],
  );

  const { layer, renameReason } = opened;
  return (
    <>
      <ElementMenu
        at={at}
        onClose={() => setAt(null)}
        onRename={layer === undefined ? undefined : () => setRenaming(layer)}
        renameReason={renameReason}
        onCloseFocus={() => (opener.current as HTMLElement | null)?.focus?.()}
      />
      <NameDialog
        open={renaming !== null}
        title={t("elementMenu.renameTitle", {
          item: renaming === null ? "" : layerItem(renaming),
        })}
        label={t("layers.nameField", { item: renaming?.kind ?? "" })}
        initialValue={renaming?.name ?? ""}
        maxLength={LAYER_NAME_MAX}
        confirm={t("layers.rename")}
        onSubmit={(name) => {
          if (renaming !== null) renameLayer(session, renaming.id, name);
          setRenaming(null);
        }}
        onCancel={() => setRenaming(null)}
      />
    </>
  );
}

/**
 * The element menu as the editor draws it (#2006): its Rename dialog asks for the layer `renaming`
 * holds, which F2 sets too (`LayerRenaming`).
 */
export function canvasElementMenuOverlay(
  renaming: DialogRequest<Layer>,
): ComponentType<EditorOverlayProps> {
  return function ElementMenuOverlay({ engine, session }: EditorOverlayProps) {
    const asked = renaming.useOpen();
    return (
      <CanvasElementMenu
        engine={engine}
        session={session}
        renaming={asked?.value ?? null}
        onRenamingChange={(next) => (next === null ? renaming.close() : renaming.open(next))}
      />
    );
  };
}
