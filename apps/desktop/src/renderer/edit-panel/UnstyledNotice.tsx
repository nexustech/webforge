import { t } from "@webforge/i18n";
import type { ComponentId } from "@webforge/model";
import { shownComponentName } from "@webforge/site-components";
import { componentOf } from "@webforge/site-components/catalogue-data";
import { useStore } from "zustand";
import type { EditorSession } from "../editor/editor-session.js";
import type { OwnDrawings } from "../editor/own-drawings.js";
import { EditNotice } from "./EditNotice.js";

/**
 * Under the Edit panel's heading, for the selected element of the site's own component `id` while the
 * page has more styles than the canvas takes and this one goes without some of its own (#2165).
 */
export function UnstyledNotice({
  id,
  session,
  unstyled,
}: {
  readonly id: ComponentId;
  readonly session: Pick<EditorSession, "history" | "ui">;
  readonly unstyled: OwnDrawings["unstyled"];
}) {
  const nodeId = useStore(session.ui, (ui) => ui.nodeId);
  const lacking = useStore(unstyled, (ids) => nodeId !== null && ids.has(nodeId));
  const component = useStore(session.history.document, (site) => componentOf(site, id));
  if (!lacking || component === undefined) return null;
  return (
    <EditNotice>
      <p className="m-0 [overflow-wrap:anywhere]">
        {t("componentImport.unstyled", { name: shownComponentName(component.descriptor) })}
      </p>
    </EditNotice>
  );
}
