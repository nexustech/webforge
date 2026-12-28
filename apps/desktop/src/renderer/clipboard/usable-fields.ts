import type { NodeDoc, SiteDoc } from "@webforge/model";
import { type ComponentDef, withLook } from "@webforge/site-components";

/**
 * Which of `copied`, style values by field, `node` can use once it has them: a field may only be
 * available with another that comes with it (an FAQ's title beside its questions, in a Wide
 * section), or stop being (an Image's shape, once it has a frame). Asked of what the node draws
 * with after the change: a value left unset is its kind's look in the theme's `looks` (3.12), else
 * its default. No field another one's availability goes by has a condition of its own, so one look
 * at all of them is enough.
 */
export function usableFields(
  component: ComponentDef,
  looks: SiteDoc["theme"]["looks"],
  node: NodeDoc,
  copied: Readonly<Record<string, unknown>>,
): (name: string) => boolean {
  const own = Object.fromEntries(
    Object.entries({ ...node.props, ...copied }).filter(([, value]) => value !== undefined),
  );
  const after = { ...component.defaults, ...withLook(own, node.type, looks) };
  return (name) => component.fields[name]?.unavailable?.(after) === undefined;
}
