import { leftOutRoots } from "@webforge/model";
import { leftOutBy } from "@webforge/site-components/catalogue-data";
import { elementPlace } from "../fields.js";
import { withoutLeftOut } from "../left-out.js";
import type { CheckRule } from "../types.js";

/**
 * Items a build leaves out for want of a component to draw them with (#2937, {@link leftOutBy}):
 * one of the site's own components that shows nothing or is at fault, or an item from a newer
 * version. Each once, where it's kept, with why. *Should fix* on export and publish alike, so it
 * never stops either: the website is the same without the item, and the person may not be able to
 * put its code right. Listed only while there is one, as few sites have any.
 *
 * Code its owner hasn't kept isn't listed: whether they will is asked as they publish or export, so
 * until then such an item isn't known to be left out. Nor is one that isn't drawn yet.
 */
export const leftOutRule: CheckRule = {
  id: "leftOut",
  level: "should",
  onlyWhenFound: true,
  // Draft pages too, which `leftOutRoots` passes over, so `withoutLeftOut` is the other rules' own.
  drafts: true,
  leftOut: true,
  check: ({ site, catalogue }) => {
    // With nothing left out, as in most sites, no walk of its elements for it.
    if (withoutLeftOut(site, catalogue) === site) return [];
    return leftOutRoots(site, (node) => leftOutBy(catalogue, node) !== undefined).flatMap(
      ({ node, on }) => {
        const reason = leftOutBy(catalogue, node);
        return reason === undefined || reason === "untrusted"
          ? []
          : [
              {
                key: `${on}/${node.props.id}`,
                place: elementPlace({ on, node }),
                values: { leftOut: reason },
              },
            ];
      },
    );
  },
};
