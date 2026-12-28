import type { NodeDoc } from "@webforge/model";
import { type ComponentDef, itemClassGroups } from "@webforge/site-components";
import type { EditorSession } from "../editor-session.js";
import type { FieldTarget } from "../field-target.js";
import { useDocument, useUi } from "../use-document.js";
import { placed, placeFacts } from "../where-placed.js";
import { type ItemCssServices, ItemCssView } from "./ItemCssView.js";

/**
 * The CSS tab for `node` (3.14): its classes grouped by the Appearance control that set them, from
 * its own values with its kind's look in the theme under them (3.12), as it renders where it is; each
 * named as `component`'s Style tab names it. `target` is where that is: none for one
 * that's on no page.
 */
export function ItemCss({
  session,
  node,
  target,
  component,
  services,
}: {
  readonly session: Pick<EditorSession, "history" | "ui" | "catalogue">;
  readonly node: NodeDoc;
  readonly target?: FieldTarget;
  readonly component: ComponentDef;
  readonly services: ItemCssServices;
}) {
  const looks = useDocument(session, (site) => site.theme.looks);
  const pageId = useUi(session, (ui) => ui.pageId);
  const nodes = useDocument(
    session,
    (site) => (target === undefined ? [] : placed(session, site, pageId, target).nodes),
    (one, other) => one.length === other.length && one.every((each, at) => each === other[at]),
  );
  const groups = itemClassGroups([...nodes.slice(0, -1), node], placeFacts(session, { looks })).map(
    (group) => ({
      ...group,
      fromLook: node.props[group.field] === undefined,
    }),
  );
  return (
    <ItemCssView
      session={session}
      {...services}
      groups={groups}
      labelOf={(field) => component.fields[field]?.label ?? field}
    />
  );
}
