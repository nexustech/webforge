import {
  type NodeDoc,
  type Responsive,
  resolveResponsive,
  type SiteDoc,
  sameJson,
} from "@webforge/model";
import { asOffered, type ComponentDef, withLook } from "@webforge/site-components";

type Values = Readonly<Record<string, unknown>>;
type Looks = SiteDoc["theme"]["looks"];

/** Whether two values, each set once or per device, are the same on every device. */
const sameOnEach = (one: unknown, other: unknown): boolean =>
  (["desktop", "tablet", "mobile"] as const).every((device) =>
    sameJson(
      resolveResponsive(one as Responsive<unknown>, device),
      resolveResponsive(other as Responsive<unknown>, device),
    ),
  );

/**
 * What `node` draws with once it has `values`, by field: a value left unset is its kind's look in the
 * theme's `looks` (3.12), else its default.
 */
function drawnWith(component: ComponentDef, looks: Looks, node: NodeDoc, values: Values): Values {
  const own = Object.fromEntries(
    Object.entries({ ...node.props, ...values }).filter(([, value]) => value !== undefined),
  );
  return { ...component.defaults, ...withLook(own, node.type, looks) };
}

/**
 * Which of `copied`, style values by field, `node` can use once it has them: a field may only be
 * available with another that comes with it (an FAQ's title beside its questions, in a Wide
 * section), or stop being (an Image's shape, once it has a frame). Nor is a choice any use that
 * would draw the one it draws already, as it offers neither (a List's numbers for its bullets, with
 * an icon). Asked of what the node draws with after the change. No field another one's availability
 * goes by has a condition of its own, so one look at all of them is enough.
 */
export function usableFields(
  component: ComponentDef,
  looks: Looks,
  node: NodeDoc,
  copied: Values,
): (name: string) => boolean {
  const before = drawnWith(component, looks, node, {});
  const after = drawnWith(component, looks, node, copied);
  return (name) => {
    const field = component.fields[name];
    if (field?.unavailable?.(after) !== undefined) return false;
    if (field?.kind !== "select" || field.offered?.(after) === undefined) return true;
    return !sameOnEach(asOffered(field, before[name], after), asOffered(field, after[name], after));
  };
}
