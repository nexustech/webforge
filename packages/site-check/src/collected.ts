import type { NodeDoc } from "@webforge/model";
import {
  type Catalogue,
  type Collects,
  collectsOf,
} from "@webforge/site-components/catalogue-data";

/**
 * What `node` collects from a visitor, as its kind declares in `catalogue` (#1643): a message
 * through the form service, a sign-up to the person's own address, or nothing. Found by the
 * declaration, never by the component's name, so a new form is checked as soon as it says so.
 */
export function collectedBy(catalogue: Catalogue, node: NodeDoc): Collects | undefined {
  if (!Object.hasOwn(catalogue, node.type)) return undefined;
  const kind = catalogue[node.type];
  return collectsOf(kind?.collects, node.props, kind?.defaults);
}
