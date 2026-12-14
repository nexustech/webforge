import { t } from "@webforge/i18n";
import { type ReactNode, useRef } from "react";
import type { EditorSession } from "../editor/editor-session.js";
import { fieldTarget } from "../editor/field-target.js";
import { useDocument, useUi } from "../editor/use-document.js";
import { useContextualToolbar } from "./contextual-toolbar-context.js";
import { type PreferencesStore, usePreferences } from "./preferences-store.js";
import { useFitLevel } from "./toolbar-fit.js";

/**
 * The selected element's own toolbar (SP-4): a Heading's level, a List's *Add item*, the Columns'
 * layout, the Header's and the Footer's. At the right end of the breadcrumb line (UI5b, 29 Nov
 * 2026, amending UI5a's row of its own), which is always there, so selecting never moves the
 * canvas. After the crumbs in the Tab order.
 */
export function ElementToolbarRow({
  shown,
  children,
}: {
  /**
   * Which toolbar it holds (the selected element's type and id): a new one is fitted in the render
   * that draws it, before paint, not a frame later (#2488).
   */
  readonly shown?: string;
  readonly children?: ReactNode;
}) {
  const row = useRef<HTMLDivElement>(null);
  // Too wide for the line, its toolbar's group names go (`TOOLBAR_NAME_CLASS`); its words never
  // wrap up over the canvas toolbar (#1577). Clipped sideways only, so a focus ring shows whole.
  const compact = useFitLevel(row, 1, { shown }) === 1;
  return (
    <div
      ref={row}
      role="toolbar"
      aria-label={t("elementToolbar.label")}
      data-compact={compact ? "" : undefined}
      className="group/element-toolbar flex min-w-0 items-center overflow-x-clip whitespace-nowrap text-foreground"
    >
      {children}
    </div>
  );
}

/** The selected element's toolbar (SP-4), if its type has one and the mode allows it. */
export function SelectedElementToolbar({
  session,
  preferences,
}: {
  readonly session: EditorSession;
  readonly preferences: PreferencesStore;
}) {
  const contentMode = usePreferences(preferences, (state) => state.mode !== "design");
  const pageId = useUi(session, (state) => state.pageId);
  const nodeId = useUi(session, (state) => state.nodeId);
  // Wherever it is: the page, the shared Header or Footer, a linked copy.
  const type = useDocument(
    session,
    (site) => fieldTarget(site, session.library, pageId, nodeId)?.node.type,
  );
  const toolbar = useContextualToolbar(type);
  if (toolbar === undefined || nodeId === null) return null;
  if (contentMode && toolbar.inContentMode !== true) return null;
  const Toolbar = toolbar.component;
  return (
    <ElementToolbarRow shown={`${type}|${nodeId}`}>
      {/* Keyed by the element, so another element of the type starts afresh. */}
      <Toolbar key={nodeId} nodeId={nodeId} />
    </ElementToolbarRow>
  );
}
