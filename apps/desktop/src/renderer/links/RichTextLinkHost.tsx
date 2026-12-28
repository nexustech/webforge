import type { CanvasEngine, RichTextAt } from "@webforge/engine";
import { findNode, type SiteDoc } from "@webforge/model";
import { useEffect, useState } from "react";
import { ADVANCED_FIELDS, advancedFieldLabel } from "../editor/editing/advanced-fields.js";
import { currentPage, type EditorSession, textSessionKey } from "../editor/editor-session.js";
import { changedLabel, labelFor } from "../editor/labels.js";
import { applyAnchor, type LinkFieldChange } from "../editor/link-change.js";
import { createTextLinkRequests, TextLinkDialog, type TextLinkRequest } from "./TextLinkDialog.js";

/**
 * Gives a section linked to for the first time its anchor (F-ED-18), as part of the text-editing
 * session the link is made in (`at`, the field being edited): the session ends as one step
 * ("Edited Text text"), and undoing it takes the anchor away with the link (D1). Without that
 * field, the anchor is a step of its own.
 */
function giveAnchor(
  session: EditorSession,
  site: SiteDoc,
  change: LinkFieldChange,
  at: RichTextAt | null,
): void {
  const { anchor } = change;
  const page = anchor === undefined ? undefined : site.pages[anchor.pageId];
  const shown = currentPage(session)?.doc;
  if (anchor === undefined || page === undefined || shown === undefined) {
    return;
  }
  const { pageId } = session.ui.getState();
  const node = at === null ? undefined : findNode(shown.content, (n) => n.props.id === at.nodeId);
  const recipe = (draft: SiteDoc) => applyAnchor(draft, site, anchor);
  if (at === null || node === undefined) {
    const section = findNode(page.doc.content, (n) => n.props.id === anchor.nodeId);
    const label = changedLabel(
      {
        kind: "props",
        nodeId: anchor.nodeId,
        componentType: section?.type ?? null,
        field: ADVANCED_FIELDS.anchorId,
        page: page.doc,
        selection: null,
      },
      session.library,
      advancedFieldLabel(ADVANCED_FIELDS.anchorId),
    );
    session.edit("props", label, recipe);
    return;
  }
  const edit = {
    kind: "text" as const,
    nodeId: at.nodeId,
    componentType: node.type,
    field: at.field,
    page: shown,
    selection: at.nodeId,
  };
  session.edit("text", labelFor(edit, session.library), recipe, {
    coalesceKey: textSessionKey(pageId, at.nodeId, at.field),
  });
}

/**
 * Picks links in rich text on the canvas (F-ED-3, F-ED-18) with the link dialog: a page of the
 * site or a section on it, an e-mail address, a phone number or a web address. The engine's format
 * toolbar asks; the dialog answers.
 */
export function RichTextLinkHost({
  session,
  engine,
}: {
  readonly session: EditorSession;
  readonly engine: CanvasEngine | null;
}) {
  const { document } = session.history;
  const [request, setRequest] = useState<TextLinkRequest<RichTextAt | null> | null>(null);

  useEffect(() => {
    if (engine === null) {
      return;
    }
    const requests = createTextLinkRequests<RichTextAt | null>(setRequest, () =>
      document.getState(),
    );
    engine.setLinkPicker(requests.ask);
    return () => {
      engine.setLinkPicker(null);
      requests.cancel();
    };
  }, [engine, document]);

  return (
    <TextLinkDialog
      request={request}
      currentSite={() => document.getState()}
      library={() => session.library}
      onLink={(change, _href, at) => giveAnchor(session, document.getState(), change, at)}
    />
  );
}
