import { t } from "@webforge/i18n";
import type { ReactNode } from "react";
import type { EditorSession } from "../editor/editor-session.js";
import { fieldTarget } from "../editor/field-target.js";
import { useDocument, useUi } from "../editor/use-document.js";
import { useContextualToolbar } from "./contextual-toolbar-context.js";
import { type PreferencesStore, usePreferences } from "./preferences-store.js";

/**
 * The selected element's own toolbar (SP-4): a Heading's level, a List's *Add item*, the Columns'
 * layout, the Header's and the Footer's. At the right end of the breadcrumb line (UI5b, 29 Nov
 * 2026, amending UI5a's row of its own), which is always there, so selecting never moves the
 * canvas. After the crumbs in the Tab order.
 */
export function ElementToolbarRow({ children }: { readonly children?: ReactNode }) {
  return (
    <div
      role="toolbar"
      aria-label={t("elementToolbar.label")}
      // It may shrink: a toolbar too wide for the line fits itself to it (#1577).
      className="flex min-w-0 items-center text-foreground"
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
    <ElementToolbarRow>
      {/* Keyed by the element, so another element of the type starts afresh. */}
      <Toolbar key={nodeId} nodeId={nodeId} />
    </ElementToolbarRow>
  );
}
